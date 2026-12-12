// terminALL's voice helper: dictation on this Mac with SFSpeechRecognizer and AVAudioEngine, for the Electron
// app's main process (src/core/voice/helperEngine.ts). It reads one JSON command per line on stdin and writes
// one JSON event per line on stdout; every event carries the id of the recording it is about.
//
// Commands: {"command":"start","id":"…","locale":"en-US"}  {"command":"stop","id":"…"}  {"command":"cancel","id":"…"}
// Events:   {"id":"…","event":"listening"}  {"id":"…","event":"level","level":0.42}
//           {"id":"…","event":"partial","text":"…"}  {"id":"…","event":"final","text":"…"}
//           {"id":"…","event":"error","message":"…"}  {"id":"…","event":"refused","state":"denied","message":"…"}
//
// Recognition always runs on this Mac (requiresOnDeviceRecognition): a language that isn't downloaded for
// on-device dictation is refused, never sent to Apple's servers. All the work happens on the main queue.
// `terminall-voice --check` prints the permissions and the on-device languages, without asking or listening.

import AVFoundation
import Foundation
import Speech

let locales = ["en-US": "English", "tr-TR": "Turkish"]

enum Message {
    static let speechDenied = "terminALL isn't allowed to use speech recognition. Allow it in System Settings › "
        + "Privacy & Security › Speech Recognition, then try again."
    static let micDenied = "terminALL isn't allowed to use the microphone. Allow it in System Settings › "
        + "Privacy & Security › Microphone, then try again."
    static let restricted = "Speech recognition or the microphone is turned off on this Mac by its administrator or Screen Time."
    static let noMicrophone = "No microphone was found. Connect one, or choose one under System Settings › Sound › Input."
    static let wrongLocale = "Voice input works in English (en-US) and Turkish (tr-TR) only."

    static func unavailable(_ locale: String) -> String {
        let name = locales[locale] ?? locale
        return "\(name) isn't available for on-device dictation on this Mac. Download \(name) under System Settings › "
            + "Keyboard › Dictation, then try again. terminALL never sends your voice to a server."
    }
}

/// Writes one JSON line to stdout (only ever called on the main queue, so lines never mix).
func send(_ fields: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: fields) else { return }
    try? FileHandle.standardOutput.write(contentsOf: data + Data("\n".utf8))
}

// MARK: - permissions

enum Access { case granted, denied, restricted }

/// Speech recognition access, asking macOS once if nobody has answered yet.
func speechAccess(_ answer: @escaping (Access) -> Void) {
    func access(_ status: SFSpeechRecognizerAuthorizationStatus) -> Access {
        status == .authorized ? .granted : status == .restricted ? .restricted : .denied
    }
    let status = SFSpeechRecognizer.authorizationStatus()
    guard status == .notDetermined else { return answer(access(status)) }
    SFSpeechRecognizer.requestAuthorization { status in DispatchQueue.main.async { answer(access(status)) } }
}

/// Microphone access, asking macOS once if nobody has answered yet.
func microphoneAccess(_ answer: @escaping (Access) -> Void) {
    func access(_ status: AVAuthorizationStatus) -> Access {
        status == .authorized ? .granted : status == .restricted ? .restricted : .denied
    }
    let status = AVCaptureDevice.authorizationStatus(for: .audio)
    guard status == .notDetermined else { return answer(access(status)) }
    AVCaptureDevice.requestAccess(for: .audio) { granted in
        DispatchQueue.main.async { answer(granted ? .granted : access(AVCaptureDevice.authorizationStatus(for: .audio))) }
    }
}

/// The microphone level shown while listening, 0 to 1: the buffer's loudness from -50 dB (silence) to 0 dB.
func level(_ buffer: AVAudioPCMBuffer) -> Double {
    guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
    let count = Int(buffer.frameLength)
    var sum: Float = 0
    for i in 0..<count { sum += samples[i] * samples[i] }
    let rms = Double((sum / Float(count)).squareRoot())
    guard rms > 0 else { return 0 }
    return min(max((20 * log10(rms) + 50) / 50, 0), 1)
}

// MARK: - one recording

final class Recording {
    let id: String
    let locale: String
    private var ended = false
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var engine: AVAudioEngine?

    init(id: String, locale: String) {
        self.id = id
        self.locale = locale
    }

    /// Checks the language first (so nobody is asked for a permission that couldn't be used), then the
    /// permissions, then opens the microphone.
    func start() {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)),
              recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
            return refuse("unavailable", Message.unavailable(locale))
        }
        self.recognizer = recognizer
        speechAccess { speech in
            guard self.allowed(speech, else: Message.speechDenied) else { return }
            microphoneAccess { mic in
                guard self.allowed(mic, else: Message.micDenied) else { return }
                self.listen()
            }
        }
    }

    /// Releases the microphone; the recognizer goes on to the final text.
    func stop() {
        guard !ended else { return }
        guard let request else { return cancel() }        // let go before the microphone opened
        closeMicrophone()
        request.endAudio()
    }

    /// Releases the microphone and drops the recognition.
    func cancel() {
        ended = true
        closeMicrophone()
        task?.cancel()
        task = nil
    }

    private func allowed(_ access: Access, else denied: String) -> Bool {
        if ended { return false }                          // cancelled while macOS was asking
        switch access {
        case .granted: return true
        case .restricted: refuse("denied", Message.restricted)
        case .denied: refuse("denied", denied)
        }
        return false
    }

    private func listen() {
        guard let recognizer else { return }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        let engine = AVAudioEngine()
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return refuse("error", Message.noMicrophone) }

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in self?.heard(result, error) }
        node.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            request.append(buffer)
            let value = level(buffer)
            DispatchQueue.main.async { self?.report(level: value) }
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            node.removeTap(onBus: 0)
            task?.cancel()
            return refuse("error", "The microphone couldn't start: \(error.localizedDescription)")
        }
        self.request = request
        self.engine = engine
        emit(["event": "listening"])
    }

    private func heard(_ result: SFSpeechRecognitionResult?, _ error: Error?) {
        if ended { return }
        if let result {
            let text = result.bestTranscription.formattedString
            if result.isFinal {
                emit(["event": "final", "text": text])
                return cancel()
            }
            emit(["event": "partial", "text": text])
        }
        if let error {
            emit(["event": "error", "message": error.localizedDescription])
            cancel()
        }
    }

    private func report(level value: Double) {
        if !ended && engine != nil { emit(["event": "level", "level": (value * 1000).rounded() / 1000]) }
    }

    private func closeMicrophone() {
        guard let engine else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        self.engine = nil
    }

    private func refuse(_ state: String, _ message: String) {
        ended = true
        emit(["event": "refused", "state": state, "message": message])
    }

    private func emit(_ fields: [String: Any]) {
        send(fields.merging(["id": id]) { kept, _ in kept })
    }
}

// MARK: - commands

var current: Recording?

func handle(_ line: String) {
    guard let data = line.data(using: .utf8),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let command = json["command"] as? String, let id = json["id"] as? String else { return }
    switch command {
    case "start":
        current?.cancel()                                  // one microphone: a new recording replaces the old
        current = nil
        let locale = json["locale"] as? String ?? ""
        guard locales[locale] != nil else {
            return send(["id": id, "event": "refused", "state": "error", "message": Message.wrongLocale])
        }
        let recording = Recording(id: id, locale: locale)
        current = recording
        recording.start()
    case "stop" where current?.id == id:
        current?.stop()
    case "cancel" where current?.id == id:
        current?.cancel()
        current = nil
    default:
        break
    }
}

/// What --check prints: the permissions as macOS has them, and which languages work on this Mac.
func check() {
    let speech = switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: "granted"
    case .denied: "denied"
    case .restricted: "restricted"
    case .notDetermined: "not asked yet"
    @unknown default: "unknown"
    }
    let microphone = switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: "granted"
    case .denied: "denied"
    case .restricted: "restricted"
    case .notDetermined: "not asked yet"
    @unknown default: "unknown"
    }
    var onDevice: [String: Bool] = [:]
    for locale in locales.keys {
        onDevice[locale] = SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition ?? false
    }
    send(["speech": speech, "microphone": microphone, "onDevice": onDevice])
}

if CommandLine.arguments.contains("--check") {
    check()
    exit(0)
}

signal(SIGPIPE, SIG_IGN)                                   // the app went away: writes fail quietly, then stdin ends
Thread {
    while let line = readLine() { DispatchQueue.main.async { handle(line) } }
    DispatchQueue.main.async {                             // stdin closed: the app quit or let go of the helper
        current?.cancel()
        exit(0)
    }
}.start()
dispatchMain()
