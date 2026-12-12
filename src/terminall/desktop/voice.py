"""Voice input for the desktop window: speech recognition on this Mac, in English or Turkish.

The page starts a recording, asks for its state while it runs (the microphone level and the words heard
so far) and stops or cancels it. The finished text is only handed back to the page: nothing is typed or
sent from here.

Recognition always runs on this Mac (`requiresOnDeviceRecognition`). When a language isn't downloaded
for on-device dictation, the recording is refused with a message saying where to download it; the
audio is never sent to Apple's servers instead.

The macOS side (SFSpeechRecognizer and AVAudioEngine through PyObjC) is a backend that tests replace
with a fake. Its frameworks are imported only when a recording starts, so the rest of terminALL works
without them."""
from __future__ import annotations

import math
import sys
import threading
import time
import uuid

# The languages voice input understands, by the locale the recognizer is made for
LOCALES = {"en-US": "English", "tr-TR": "Turkish"}

# A recording's states. It starts IDLE while the permissions and the language are checked and the
# microphone opens, then LISTENING; TRANSCRIBING after stop (the microphone is already off) until the
# last words are in. It ends in one of the others.
IDLE, LISTENING, TRANSCRIBING = "idle", "listening", "transcribing"
DONE, CANCELLED, ERROR, DENIED, UNAVAILABLE = "done", "cancelled", "error", "denied", "unavailable"
ACTIVE = (IDLE, LISTENING, TRANSCRIBING)
STATES = ACTIVE + (DONE, CANCELLED, ERROR, DENIED, UNAVAILABLE)

MAX_LISTEN = 60.0        # seconds a recording listens before it stops by itself
FINAL_WAIT = 8.0         # seconds after stop to wait for the last words; then the words heard so far are kept
PERMISSION_WAIT = 300.0  # seconds to wait for an answer to macOS's permission prompt
KEPT = 10                # ended recordings remembered, so the page can still read how one ended

# what each backend access check answers
GRANTED, REFUSED, RESTRICTED = "granted", "denied", "restricted"

# Why terminALL asks (shown in macOS's prompts); scripts/make_app.py puts the same text in the app
USAGE = {
    "NSMicrophoneUsageDescription": "terminALL listens while you dictate a prompt, and only then.",
    "NSSpeechRecognitionUsageDescription": "terminALL turns what you dictate into text on this Mac; "
                                           "nothing is sent to a server.",
}

MISSING = ("Voice input needs two more Python packages, pyobjc-framework-Speech and pyobjc-framework-AVFoundation. "
           "Install terminALL's requirements again, then restart it.")
NOT_MACOS = "Voice input works on macOS only."
SPEECH_DENIED = ("terminALL isn't allowed to use speech recognition. Allow it in System Settings › Privacy & "
                 "Security › Speech Recognition, then try again.")
MIC_DENIED = ("terminALL isn't allowed to use the microphone. Allow it in System Settings › Privacy & Security › "
              "Microphone, then try again.")
RESTRICTED_MESSAGE = "Speech recognition or the microphone is turned off on this Mac by its administrator or Screen Time."
NOTHING_HEARD = "Nothing was heard."
WRONG_LOCALE = "Voice input works in English (en-US) and Turkish (tr-TR) only."
UNKNOWN = "This recording has ended or was replaced. Start a new one."
CLOSED = "Voice input is off because the window is closing."


def unavailable_message(locale: str) -> str:
    """What to do when `locale` can't be recognized on this Mac."""
    name = LOCALES.get(locale, locale)
    return (f"{name} isn't available for on-device dictation on this Mac. Download {name} under System Settings › "
            "Keyboard › Dictation, then try again. terminALL never sends your voice to a server.")


class VoiceError(Exception):
    """A backend couldn't open the microphone or the recognizer; the message is shown to the user."""


class _Recording:
    def __init__(self, locale: str):
        self.id = uuid.uuid4().hex
        self.locale = locale
        self.state = IDLE
        self.level = 0.0
        self.partial = ""
        self.text = ""
        self.message = ""
        self.handle = None                  # the backend's capture while the microphone or recognizer is open
        self.listening_since = 0.0
        self.listened = 0.0
        self.stopped = threading.Event()    # left LISTENING
        self.ended = threading.Event()      # reached an end state

    def view(self, max_listen: float) -> dict:
        seconds = self.listened or (time.monotonic() - self.listening_since if self.listening_since else 0.0)
        return {"id": self.id, "locale": self.locale, "state": self.state, "level": round(self.level, 3),
                "partial": self.partial, "text": self.text, "message": self.message,
                "seconds": round(seconds, 1), "maxSeconds": max_listen}


class Voice:
    """The window's voice input: one recording at a time, as there is one microphone. Every method
    returns at once; checking permissions, opening the microphone and the timeouts happen on a
    background thread. The backend is always called without the lock held, as its callbacks take it."""

    def __init__(self, backend=None, max_listen: float = MAX_LISTEN, final_wait: float = FINAL_WAIT):
        self._backend = backend if backend is not None else NoBackend()
        self._max_listen = max_listen
        self._final_wait = final_wait
        self._lock = threading.Lock()
        self._recordings: dict[str, _Recording] = {}      # oldest first
        self._current: _Recording | None = None
        self._closed = False

    # ------------------------------------------------------------------ the page's calls
    def start(self, locale: str) -> dict:
        """Starts a recording in `locale`, replacing (cancelling) one that is still running."""
        if not isinstance(locale, str) or locale not in LOCALES:
            return {"error": WRONG_LOCALE}
        with self._lock:
            if self._closed:
                return {"error": CLOSED}
            old = self._current
            rec = _Recording(locale)
            self._recordings[rec.id] = rec
            self._current = rec
            replaced = self._end(old, CANCELLED, "Replaced by a new recording.") if old and old.state in ACTIVE else None
            self._forget_old()
            view = rec.view(self._max_listen)
        _release(replaced)
        threading.Thread(target=self._run, args=(rec,), daemon=True, name="terminall-voice").start()
        return view

    def stop(self, rid: str) -> dict:
        """Stops listening: the microphone is released now, and the text follows once the last words are
        in (TRANSCRIBING, then DONE). Stopping a recording that has ended changes nothing."""
        handle = None
        with self._lock:
            rec = self._recordings.get(rid)
            if rec is None:
                return {"error": UNKNOWN}
            if rec.state == IDLE:                   # let go before the microphone opened: nothing to transcribe
                self._end(rec, DONE, NOTHING_HEARD)
            elif rec.state == LISTENING:
                handle = self._to_transcribing(rec, "")
            view = rec.view(self._max_listen)
        if handle is not None:
            _finish(handle)
        return view

    def cancel(self, rid: str) -> dict:
        """Stops and drops the words heard; the microphone is released. Cancelling an ended recording
        changes nothing."""
        with self._lock:
            rec = self._recordings.get(rid)
            if rec is None:
                return {"error": UNKNOWN}
            handle = self._end(rec, CANCELLED, "") if rec.state in ACTIVE else None
            view = rec.view(self._max_listen)
        _release(handle)
        return view

    def state(self, rid: str) -> dict:
        with self._lock:
            rec = self._recordings.get(rid)
            return rec.view(self._max_listen) if rec else {"error": UNKNOWN}

    def close(self) -> None:
        """The window is closing: a running recording is cancelled and its microphone released, and no
        new one starts. Safe to call more than once."""
        with self._lock:
            self._closed = True
            rec = self._current
            handle = self._end(rec, CANCELLED, CLOSED) if rec and rec.state in ACTIVE else None
        _release(handle)

    # ------------------------------------------------------------------ the background thread
    def _run(self, rec: _Recording) -> None:
        try:
            problem = self._check(rec.locale)
        except Exception as e:                      # a backend that breaks must not leave the page waiting
            problem = (ERROR, f"Voice input couldn't start: {e}")
        if problem:
            with self._lock:
                if rec.state == IDLE:
                    self._end(rec, *problem)
            return
        with self._lock:
            if rec.state != IDLE:                   # cancelled, stopped or replaced while asking
                return
        try:
            handle = self._backend.open(rec.locale, lambda kind, value: self._report(rec, kind, value))
        except Exception as e:
            with self._lock:
                if rec.state == IDLE:
                    self._end(rec, ERROR, str(e) if isinstance(e, VoiceError) else f"Voice input couldn't start: {e}")
            return
        with self._lock:
            late = rec.state != IDLE
            if not late:
                rec.handle = handle
                rec.state = LISTENING
                rec.listening_since = time.monotonic()
        if late:
            _release(handle)
            return
        self._watch(rec)

    def _check(self, locale: str) -> tuple[str, str] | None:
        """Why a recording in `locale` can't start, or None. The language comes first, so nobody is asked
        for a permission that couldn't be used."""
        b = self._backend
        problem = b.problem()
        if problem:
            return UNAVAILABLE, problem
        if not b.on_device(locale):
            return UNAVAILABLE, unavailable_message(locale)
        for ask, denied in ((b.speech_access, SPEECH_DENIED), (b.microphone_access, MIC_DENIED)):
            answer = ask()
            if answer == RESTRICTED:
                return DENIED, RESTRICTED_MESSAGE
            if answer != GRANTED:
                return DENIED, denied
        return None

    def _watch(self, rec: _Recording) -> None:
        """Stops a recording that listened for too long, and ends one whose last words don't come."""
        if not rec.stopped.wait(self._max_listen):
            with self._lock:
                handle = self._to_transcribing(rec, f"Stopped listening after {self._max_listen:g} seconds.") \
                    if rec.state == LISTENING else None
            if handle is not None:
                _finish(handle)
        if not rec.ended.wait(self._final_wait):
            with self._lock:
                handle = self._end(rec, DONE, "") if rec.state == TRANSCRIBING else None
            _release(handle)

    def _report(self, rec: _Recording, kind: str, value) -> None:
        """What the backend heard; anything arriving after the recording ended (cancelled, replaced) is dropped."""
        handle = None
        with self._lock:
            if rec.state not in (LISTENING, TRANSCRIBING):
                return
            if kind == "level":
                if rec.state == LISTENING:
                    rec.level = _clamp(value)
            elif kind == "partial":
                rec.partial = str(value).strip()
            elif kind == "final":
                rec.partial = str(value).strip()
                handle = self._end(rec, DONE, "")
            elif kind == "error":
                if rec.state == TRANSCRIBING:       # often "no speech": keep what was heard
                    handle = self._end(rec, DONE, "")
                else:
                    handle = self._end(rec, ERROR, f"Voice input stopped: {value}")
        _release(handle)

    # ------------------------------------------------------------------ state changes (lock held)
    def _to_transcribing(self, rec: _Recording, message: str):
        rec.state = TRANSCRIBING
        rec.level = 0.0
        rec.message = message
        rec.listened = time.monotonic() - rec.listening_since
        rec.stopped.set()
        return rec.handle

    def _end(self, rec: _Recording, state: str, message: str):
        """Ends `rec` and returns its backend capture, which the caller releases once the lock is let go."""
        if rec.state == LISTENING:
            rec.listened = time.monotonic() - rec.listening_since
        rec.state = state
        rec.level = 0.0
        if state == DONE:
            rec.text = rec.partial
            rec.message = message or (rec.message if rec.text else NOTHING_HEARD)
        else:
            rec.partial = rec.text = ""
            rec.message = message
        rec.stopped.set()
        rec.ended.set()
        handle, rec.handle = rec.handle, None
        return handle

    def _forget_old(self) -> None:
        ended = [rid for rid, r in self._recordings.items() if r is not self._current and r.state not in ACTIVE]
        for rid in ended[:max(0, len(ended) - KEPT)]:
            del self._recordings[rid]


def _finish(handle) -> None:
    try:
        handle.finish()
    except Exception:                              # the microphone may already be gone; nothing to keep open
        _release(handle)


def _release(handle) -> None:
    if handle is None:
        return
    try:
        handle.cancel()
    except Exception:
        pass


def _clamp(value) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return 0.0
    return 0.0 if math.isnan(v) else min(max(v, 0.0), 1.0)


def level(samples) -> float:
    """The microphone level shown while listening, 0 to 1, from one buffer of samples: its loudness in
    decibels, from -50 dB (silence) to 0 dB (full scale)."""
    n = len(samples)
    if not n:
        return 0.0
    rms = math.sqrt(sum(x * x for x in samples) / n)
    if rms <= 0:
        return 0.0
    return _clamp((20 * math.log10(rms) + 50) / 50)


# ---------------------------------------------------------------------------- backends
class NoBackend:
    """Voice input that isn't set up (a Bridge made without one): every recording is unavailable."""

    def problem(self) -> str:
        return "Voice input isn't set up in this window."


class AppleBackend:
    """SFSpeechRecognizer and AVAudioEngine through PyObjC. `modules` (Speech, AVFoundation, Foundation)
    replaces the real frameworks in tests."""

    def __init__(self, modules: tuple | None = None):
        self._modules = modules

    def _frameworks(self):
        if self._modules is None:
            try:
                import AVFoundation
                import Foundation
                import Speech
            except ImportError:
                self._modules = ()
            else:
                self._modules = (Speech, AVFoundation, Foundation)
        return self._modules

    def problem(self) -> str:
        if self._modules is None and sys.platform != "darwin":
            return NOT_MACOS
        return "" if self._frameworks() else MISSING

    def on_device(self, locale: str) -> bool:
        recognizer = _recognizer(self._frameworks(), locale)
        return bool(recognizer is not None and recognizer.isAvailable() and recognizer.supportsOnDeviceRecognition())

    def speech_access(self) -> str:
        Speech, _, Foundation = self._frameworks()
        recognizer = Speech.SFSpeechRecognizer
        status = recognizer.authorizationStatus()
        if status == Speech.SFSpeechRecognizerAuthorizationStatusNotDetermined:
            _describe_usage(Foundation)
            status = _ask(recognizer.requestAuthorization_, status)
        return _access(status, Speech.SFSpeechRecognizerAuthorizationStatusAuthorized,
                       Speech.SFSpeechRecognizerAuthorizationStatusRestricted)

    def microphone_access(self) -> str:
        _, AV, Foundation = self._frameworks()
        device, media = AV.AVCaptureDevice, AV.AVMediaTypeAudio
        status = device.authorizationStatusForMediaType_(media)
        if status == AV.AVAuthorizationStatusNotDetermined:
            _describe_usage(Foundation)
            granted = _ask(lambda answered: device.requestAccessForMediaType_completionHandler_(media, answered), None)
            status = AV.AVAuthorizationStatusAuthorized if granted else device.authorizationStatusForMediaType_(media)
        return _access(status, AV.AVAuthorizationStatusAuthorized, AV.AVAuthorizationStatusRestricted)

    def open(self, locale: str, report) -> "_AppleCapture":
        return _AppleCapture(self._frameworks(), locale, report)


class _AppleCapture:
    """One recording: the microphone feeds an on-device recognition request until finish or cancel."""

    def __init__(self, modules, locale: str, report):
        Speech, AV, Foundation = modules
        self._lock = threading.Lock()
        self._engine = None
        recognizer = _recognizer(modules, locale)
        if recognizer is None or not recognizer.supportsOnDeviceRecognition():
            raise VoiceError(unavailable_message(locale))           # never fall back to the server
        # results arrive on a queue of their own, not the main thread the window runs on; both are kept
        # referenced for as long as the recording runs
        self._queue = Foundation.NSOperationQueue.alloc().init()
        recognizer.setQueue_(self._queue)
        self._recognizer = recognizer
        request = Speech.SFSpeechAudioBufferRecognitionRequest.alloc().init()
        request.setRequiresOnDeviceRecognition_(True)
        request.setShouldReportPartialResults_(True)
        if not request.requiresOnDeviceRecognition():
            raise VoiceError(unavailable_message(locale))
        self._request = request

        engine = AV.AVAudioEngine.alloc().init()
        node = engine.inputNode()
        fmt = node.outputFormatForBus_(0)
        if fmt is None or fmt.sampleRate() <= 0 or fmt.channelCount() == 0:
            raise VoiceError("No microphone was found. Connect one, or choose one under System Settings › Sound › Input.")

        def heard(result, error):
            if result is not None:
                text = str(result.bestTranscription().formattedString())
                report("final" if result.isFinal() else "partial", text)
                if result.isFinal():
                    return
            if error is not None:
                report("error", str(error.localizedDescription()))

        self._task = recognizer.recognitionTaskWithRequest_resultHandler_(request, heard)

        def tap(buffer, when):
            request.appendAudioPCMBuffer_(buffer)
            try:
                n = int(buffer.frameLength())
                report("level", level(buffer.floatChannelData()[0].as_tuple(n)) if n else 0.0)
            except Exception:
                pass

        try:
            node.installTapOnBus_bufferSize_format_block_(0, 1024, fmt, tap)
            engine.prepare()
            ok, err = engine.startAndReturnError_(None)
        except Exception as e:
            ok, err = False, e
        if not ok:
            try:
                node.removeTapOnBus_(0)
            finally:
                self._task.cancel()
            why = err.localizedDescription() if hasattr(err, "localizedDescription") else err
            raise VoiceError(f"The microphone couldn't start{f': {why}' if why else ''}.")
        self._engine, self._node = engine, node

    def _close_microphone(self) -> None:
        if self._engine is not None:
            engine, self._engine = self._engine, None
            engine.stop()
            self._node.removeTapOnBus_(0)

    def finish(self) -> None:
        """Releases the microphone; the recognizer goes on to the final text."""
        with self._lock:
            self._close_microphone()
            self._request.endAudio()

    def cancel(self) -> None:
        """Releases the microphone and drops the recognition."""
        with self._lock:
            self._close_microphone()
            self._task.cancel()


def _recognizer(modules, locale: str):
    Speech, _, Foundation = modules
    return Speech.SFSpeechRecognizer.alloc().initWithLocale_(Foundation.NSLocale.localeWithLocaleIdentifier_(locale))


def _ask(request, fallback):
    """Calls `request(answered)` and waits for macOS to call `answered` with the user's choice."""
    answered = threading.Event()
    box = []

    def got(value):
        box.append(value)
        answered.set()

    request(got)
    answered.wait(PERMISSION_WAIT)
    return box[0] if box else fallback


def _access(status, authorized, restricted) -> str:
    return GRANTED if status == authorized else RESTRICTED if status == restricted else REFUSED


def _describe_usage(Foundation) -> None:
    """Gives the running process the reasons macOS's prompts show, when its bundle has none (python
    started from a terminal). terminALL.app has them in its Info.plist."""
    try:
        info = Foundation.NSBundle.mainBundle().infoDictionary()
        for key, text in USAGE.items():
            if info is not None and info.get(key) is None:
                info[key] = text
    except Exception:
        pass


class DemoBackend:
    """The demo's voice input: no microphone and no prompts; it 'hears' a fixed sentence a word at a time."""

    SENTENCES = {"en-US": "Add a test for the empty folder case and run the whole suite",
                 "tr-TR": "Boş klasör durumu için bir test ekle ve bütün testleri çalıştır"}

    def __init__(self, step: float = 0.35):
        self._step = step

    def problem(self) -> str:
        return ""

    def on_device(self, locale: str) -> bool:
        return locale in self.SENTENCES

    def speech_access(self) -> str:
        return GRANTED

    def microphone_access(self) -> str:
        return GRANTED

    def open(self, locale: str, report) -> "_DemoCapture":
        return _DemoCapture(self.SENTENCES[locale].split(), report, self._step)


class _DemoCapture:
    def __init__(self, words: list[str], report, step: float):
        self._words, self._report, self._step = words, report, step
        self._stop = threading.Event()
        self._cancelled = False
        self._heard = 0
        threading.Thread(target=self._speak, daemon=True, name="terminall-voice-demo").start()

    def _speak(self) -> None:
        while not self._stop.wait(self._step):
            if self._heard < len(self._words):
                self._heard += 1
                self._report("partial", " ".join(self._words[:self._heard]))
            self._report("level", 0.25 + 0.5 * abs(math.sin(time.monotonic() * 7)))
        if not self._cancelled:
            self._report("final", " ".join(self._words[:self._heard]))

    def finish(self) -> None:
        self._stop.set()

    def cancel(self) -> None:
        self._cancelled = True
        self._stop.set()
