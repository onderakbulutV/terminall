"""Voice input (desktop/voice.py) with a fake recognizer: no microphone is opened and macOS asks nothing.
The macOS backend itself runs on fake Speech, AVFoundation and Foundation modules."""
import importlib.util
import os
import threading
import time
from types import SimpleNamespace

import pytest

from terminall.desktop import voice
from terminall.desktop.voice import (CANCELLED, DENIED, DONE, ERROR, GRANTED, IDLE, LISTENING, REFUSED, RESTRICTED,
                                     TRANSCRIBING, UNAVAILABLE, AppleBackend, DemoBackend, Voice, VoiceError)


@pytest.fixture(autouse=True)
def close_every_voice(monkeypatch):
    """Each Voice made in a test is closed after it, so no timeout thread outlives the test."""
    made = []
    init = Voice.__init__

    def tracked(self, *args, **kw):
        init(self, *args, **kw)
        made.append(self)
    monkeypatch.setattr(Voice, "__init__", tracked)
    yield
    for v in made:
        v.close()


def wait_until(condition, timeout=5.0):
    for _ in range(int(timeout / 0.01)):
        if condition():
            return
        time.sleep(0.01)
    assert condition()


class FakeCapture:
    def __init__(self, locale, report):
        self.locale, self.report = locale, report
        self.mic_open, self.finished, self.cancelled = True, False, False

    def finish(self):
        self.mic_open, self.finished = False, True

    def cancel(self):
        self.mic_open, self.cancelled = False, True


class FakeBackend:
    def __init__(self, speech=GRANTED, mic=GRANTED, on_device=("en-US", "tr-TR"), problem=""):
        self.speech, self.mic, self.supported, self._problem = speech, mic, on_device, problem
        self.asked: list[str] = []
        self.captures: list[FakeCapture] = []
        self.hold_open: threading.Event | None = None      # set: open() waits for it

    def problem(self):
        return self._problem

    def on_device(self, locale):
        self.asked.append("on_device " + locale)
        return locale in self.supported

    def speech_access(self):
        self.asked.append("speech")
        return self.speech

    def microphone_access(self):
        self.asked.append("microphone")
        return self.mic

    def open(self, locale, report):
        if self.hold_open is not None:
            self.hold_open.wait(5)
        capture = FakeCapture(locale, report)
        self.captures.append(capture)
        return capture


def listening(locale="en-US", **kw):
    backend = FakeBackend()
    v = Voice(backend, **kw)
    rec = v.start(locale)
    wait_until(lambda: v.state(rec["id"])["state"] == LISTENING)
    return v, backend, backend.captures[0], rec["id"]


@pytest.mark.parametrize("locale, said", [("en-US", "add a test"), ("tr-TR", "bir test ekle")])
def test_listens_reports_level_and_words_and_gives_the_final_text(locale, said):
    v, backend, capture, rid = listening(locale)
    assert capture.locale == locale and capture.mic_open
    assert backend.asked == ["on_device " + locale, "speech", "microphone"]
    capture.report("level", 0.42)
    capture.report("partial", said.split()[0])
    s = v.state(rid)
    assert (s["state"], s["level"], s["partial"], s["text"], s["locale"]) == (LISTENING, 0.42, said.split()[0], "", locale)

    stopped = v.stop(rid)
    assert stopped["state"] == TRANSCRIBING and stopped["level"] == 0
    assert capture.finished and not capture.mic_open          # the microphone goes as soon as stop is pressed
    capture.report("level", 0.9)                               # a late buffer doesn't move the meter
    capture.report("final", said)
    s = v.state(rid)
    assert (s["state"], s["text"], s["partial"], s["message"]) == (DONE, said, said, "")
    assert v.stop(rid)["state"] == DONE                        # stopping again changes nothing


def test_cancel_drops_the_text_and_releases_the_microphone():
    v, _, capture, rid = listening()
    capture.report("partial", "secret words")
    s = v.cancel(rid)
    assert (s["state"], s["partial"], s["text"]) == (CANCELLED, "", "")
    assert capture.cancelled and not capture.mic_open
    capture.report("final", "secret words")                    # the recognizer answers late: dropped
    assert v.state(rid)["text"] == "" and v.state(rid)["state"] == CANCELLED

    v, _, capture, rid = listening()
    v.stop(rid)
    capture.report("partial", "half")
    assert v.cancel(rid)["state"] == CANCELLED and v.state(rid)["text"] == ""   # also while transcribing
    assert capture.cancelled


@pytest.mark.parametrize("speech, mic, message", [
    (REFUSED, GRANTED, voice.SPEECH_DENIED),
    (GRANTED, REFUSED, voice.MIC_DENIED),
    (RESTRICTED, GRANTED, voice.RESTRICTED_MESSAGE),
    (GRANTED, RESTRICTED, voice.RESTRICTED_MESSAGE),
])
def test_a_refused_permission_says_where_to_allow_it_and_opens_nothing(speech, mic, message):
    backend = FakeBackend(speech=speech, mic=mic)
    v = Voice(backend)
    rid = v.start("en-US")["id"]
    wait_until(lambda: v.state(rid)["state"] == DENIED)
    assert v.state(rid)["message"] == message and backend.captures == []
    assert "Privacy & Security" in voice.SPEECH_DENIED and "Microphone" in voice.MIC_DENIED


@pytest.mark.parametrize("locale, name", [("en-US", "English"), ("tr-TR", "Turkish")])
def test_a_language_not_on_this_mac_is_refused_not_sent_to_a_server(locale, name):
    backend = FakeBackend(on_device=())
    v = Voice(backend)
    rid = v.start(locale)["id"]
    wait_until(lambda: v.state(rid)["state"] == UNAVAILABLE)
    message = v.state(rid)["message"]
    assert f"Download {name} under System Settings › Keyboard › Dictation" in message
    assert backend.captures == [] and backend.asked == ["on_device " + locale]   # no prompt for nothing


@pytest.mark.parametrize("locale", ["de-DE", "en", "tr_TR", "EN-US", "", None, 7, ["en-US"]])
def test_only_english_and_turkish_are_accepted(locale):
    backend = FakeBackend()
    v = Voice(backend)
    assert v.start(locale) == {"error": voice.WRONG_LOCALE}
    time.sleep(0.05)
    assert backend.asked == [] and backend.captures == []


def test_listening_stops_by_itself_after_the_longest_recording():
    v, _, capture, rid = listening(max_listen=0.5)
    wait_until(lambda: capture.finished)
    assert not capture.mic_open
    s = v.state(rid)
    assert s["state"] == TRANSCRIBING and s["message"] == "Stopped listening after 0.5 seconds."
    capture.report("final", "run the tests")
    s = v.state(rid)
    assert (s["state"], s["text"], s["message"]) == (DONE, "run the tests", "Stopped listening after 0.5 seconds.")


def test_a_final_text_that_never_comes_keeps_the_words_heard():
    v, _, capture, rid = listening(final_wait=0.05)
    capture.report("partial", "run the tests")
    v.stop(rid)
    wait_until(lambda: v.state(rid)["state"] == DONE)
    assert v.state(rid)["text"] == "run the tests" and capture.cancelled


def test_a_recording_that_heard_nothing_ends_with_empty_text():
    v, _, capture, rid = listening(final_wait=0.05)
    v.stop(rid)
    wait_until(lambda: v.state(rid)["state"] == DONE)
    assert v.state(rid)["text"] == "" and v.state(rid)["message"] == voice.NOTHING_HEARD
    assert capture.cancelled                       # the recognizer is let go too


def test_close_releases_the_microphone_and_no_recording_starts_after():
    v, _, capture, rid = listening()
    v.close()
    assert capture.cancelled and not capture.mic_open
    assert v.state(rid)["state"] == CANCELLED and v.state(rid)["message"] == voice.CLOSED
    v.close()                                      # the window's finally and _shutdown both call it
    assert v.start("en-US") == {"error": voice.CLOSED}


def test_a_new_recording_replaces_the_running_one():
    v, backend, first, old = listening()
    first.report("partial", "old words")
    new = v.start("tr-TR")["id"]
    assert first.cancelled and v.state(old)["state"] == CANCELLED and v.state(old)["text"] == ""
    wait_until(lambda: v.state(new)["state"] == LISTENING)
    assert backend.captures[1].locale == "tr-TR"
    assert v.stop(old)["state"] == CANCELLED and backend.captures[1].mic_open   # the old id can't stop the new one


def test_unknown_and_forgotten_ids_are_refused():
    v = Voice(FakeBackend())
    for rid in ("nope", "", "../x"):
        for call in (v.stop, v.cancel, v.state):
            assert call(rid) == {"error": voice.UNKNOWN}
    first = v.start("en-US")["id"]
    for _ in range(voice.KEPT + 1):
        v.cancel(v.start("en-US")["id"])
    assert v.state(first) == {"error": voice.UNKNOWN}             # only the last few ended ones are kept


def test_stopping_or_cancelling_before_the_microphone_opened_never_leaves_it_open():
    backend = FakeBackend()
    backend.hold_open = threading.Event()
    v = Voice(backend)
    rid = v.start("en-US")["id"]
    wait_until(lambda: "microphone" in backend.asked)
    assert v.state(rid)["state"] == IDLE
    assert v.cancel(rid)["state"] == CANCELLED
    backend.hold_open.set()                                         # open() returns after the cancel
    wait_until(lambda: backend.captures and backend.captures[0].cancelled)
    assert not backend.captures[0].mic_open

    backend = FakeBackend(speech=GRANTED)
    gate = threading.Event()
    backend.speech_access = lambda: gate.wait(5) and GRANTED        # the permission prompt is still up
    v = Voice(backend)
    rid = v.start("en-US")["id"]
    s = v.stop(rid)
    assert (s["state"], s["message"]) == (DONE, voice.NOTHING_HEARD)
    gate.set()
    time.sleep(0.1)
    assert backend.captures == []


def test_a_recognizer_error_releases_the_microphone():
    v, _, capture, rid = listening()
    capture.report("error", "The audio input stopped")
    s = v.state(rid)
    assert (s["state"], s["text"]) == (ERROR, "") and "The audio input stopped" in s["message"]
    assert capture.cancelled

    v, _, capture, rid = listening()                # after stop, "no speech" keeps what was heard
    capture.report("partial", "almost")
    v.stop(rid)
    capture.report("error", "No speech detected")
    assert (v.state(rid)["state"], v.state(rid)["text"]) == (DONE, "almost")


def test_a_backend_that_fails_ends_the_recording_with_a_message():
    backend = FakeBackend()
    backend.open = lambda locale, report: (_ for _ in ()).throw(VoiceError("No microphone was found."))
    v = Voice(backend)
    rid = v.start("en-US")["id"]
    wait_until(lambda: v.state(rid)["state"] == ERROR)
    assert v.state(rid)["message"] == "No microphone was found."

    v = Voice(FakeBackend(problem=voice.MISSING))
    rid = v.start("en-US")["id"]
    wait_until(lambda: v.state(rid)["state"] == UNAVAILABLE)
    assert v.state(rid)["message"] == voice.MISSING


def test_without_a_backend_every_recording_is_unavailable():
    v = Voice()
    rid = v.start("en-US")["id"]
    wait_until(lambda: v.state(rid)["state"] == UNAVAILABLE)


def test_the_level_follows_loudness():
    assert voice.level([]) == 0 and voice.level([0.0] * 64) == 0
    assert voice.level([1.0, -1.0] * 32) == 1
    assert voice.level([10 ** (-25 / 20)] * 64) == pytest.approx(0.5)
    assert voice.level([1e-5] * 64) == 0                         # below -50 dB is silence


def test_the_demo_hears_a_sentence_without_a_microphone():
    v = Voice(DemoBackend(step=0.01))
    rid = v.start("tr-TR")["id"]
    wait_until(lambda: v.state(rid)["partial"].startswith("Boş klasör"))
    v.stop(rid)
    wait_until(lambda: v.state(rid)["state"] == DONE)
    assert v.state(rid)["text"].startswith("Boş klasör")


def test_the_app_and_the_window_give_the_same_reasons_for_the_prompts():
    script = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts", "make_app.py")
    spec = importlib.util.spec_from_file_location("make_app_for_voice", script)
    make_app = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(make_app)
    assert {k: make_app.USAGE[k] for k in voice.USAGE} == voice.USAGE


# ---------------------------------------------------------------------------- the macOS backend, on fakes
class _Obj:
    @classmethod
    def alloc(cls):
        return cls()

    def init(self):
        return self


def fake_frameworks(on_device=True, available=True, speech_status=3, mic_status=3, mic_rate=48000.0):
    log: list = []

    class Recognizer(_Obj):
        status = speech_status

        def initWithLocale_(self, locale):
            self.locale = locale
            return self

        def isAvailable(self):
            return available

        def supportsOnDeviceRecognition(self):
            return on_device

        def setQueue_(self, queue):
            log.append("queue")

        def recognitionTaskWithRequest_resultHandler_(self, request, handler):
            log.append(("task", request.on_device))
            task = SimpleNamespace(cancel=lambda: log.append("task cancel"), handler=handler)
            fw.task = task
            return task

        @classmethod
        def authorizationStatus(cls):
            return cls.status

        @classmethod
        def requestAuthorization_(cls, answered):
            log.append("speech prompt")
            threading.Thread(target=answered, args=(3,)).start()

    class Request(_Obj):
        on_device = False

        def setRequiresOnDeviceRecognition_(self, value):
            self.on_device = value

        def requiresOnDeviceRecognition(self):
            return self.on_device

        def setShouldReportPartialResults_(self, value):
            pass

        def appendAudioPCMBuffer_(self, buffer):
            log.append("buffer")

        def endAudio(self):
            log.append("end audio")

    class Node:
        def outputFormatForBus_(self, bus):
            return SimpleNamespace(sampleRate=lambda: mic_rate, channelCount=lambda: 1)

        def installTapOnBus_bufferSize_format_block_(self, bus, size, fmt, block):
            log.append("tap")
            fw.tap = block

        def removeTapOnBus_(self, bus):
            log.append("untap")

    class Engine(_Obj):
        node = Node()

        def inputNode(self):
            return self.node

        def prepare(self):
            pass

        def startAndReturnError_(self, error):
            log.append("mic on")
            return True, None

        def stop(self):
            log.append("mic off")

    class CaptureDevice:
        status = mic_status

        @classmethod
        def authorizationStatusForMediaType_(cls, media):
            return cls.status

        @classmethod
        def requestAccessForMediaType_completionHandler_(cls, media, answered):
            log.append("mic prompt")
            threading.Thread(target=answered, args=(True,)).start()

    info: dict = {}
    Speech = SimpleNamespace(SFSpeechRecognizer=Recognizer, SFSpeechAudioBufferRecognitionRequest=Request,
                             SFSpeechRecognizerAuthorizationStatusNotDetermined=0,
                             SFSpeechRecognizerAuthorizationStatusDenied=1,
                             SFSpeechRecognizerAuthorizationStatusRestricted=2,
                             SFSpeechRecognizerAuthorizationStatusAuthorized=3)
    AV = SimpleNamespace(AVAudioEngine=Engine, AVCaptureDevice=CaptureDevice, AVMediaTypeAudio="soun",
                         AVAuthorizationStatusNotDetermined=0, AVAuthorizationStatusRestricted=1,
                         AVAuthorizationStatusDenied=2, AVAuthorizationStatusAuthorized=3)
    Foundation = SimpleNamespace(NSLocale=SimpleNamespace(localeWithLocaleIdentifier_=lambda i: i),
                                 NSOperationQueue=_Obj,
                                 NSBundle=SimpleNamespace(mainBundle=lambda: SimpleNamespace(infoDictionary=lambda: info)))
    fw = SimpleNamespace(modules=(Speech, AV, Foundation), log=log, info=info, task=None, tap=None)
    return fw


def test_the_macos_backend_asks_for_on_device_recognition_only():
    fw = fake_frameworks()
    backend = AppleBackend(fw.modules)
    assert backend.problem() == "" and backend.on_device("tr-TR")
    heard = []
    capture = backend.open("tr-TR", lambda kind, value: heard.append((kind, value)))
    assert ("task", True) in fw.log and "mic on" in fw.log         # requiresOnDeviceRecognition was set

    samples = SimpleNamespace(as_tuple=lambda n: (1.0, -1.0) * (n // 2))
    fw.tap(SimpleNamespace(frameLength=lambda: 8, floatChannelData=lambda: (samples,)), None)
    result = lambda text, final: SimpleNamespace(
        bestTranscription=lambda: SimpleNamespace(formattedString=lambda: text), isFinal=lambda: final)
    fw.task.handler(result("merhaba", False), None)
    fw.task.handler(result("merhaba dünya", True), None)
    fw.task.handler(None, SimpleNamespace(localizedDescription=lambda: "No speech detected"))
    assert heard == [("level", 1.0), ("partial", "merhaba"), ("final", "merhaba dünya"),
                     ("error", "No speech detected")]

    capture.finish()
    assert fw.log[-3:] == ["mic off", "untap", "end audio"]
    capture.cancel()                                                 # the microphone is off already
    assert fw.log[-1] == "task cancel" and fw.log.count("mic off") == 1


@pytest.mark.parametrize("on_device, available", [(False, True), (True, False)])
def test_the_macos_backend_never_falls_back_to_the_server(on_device, available):
    fw = fake_frameworks(on_device=on_device, available=available)
    backend = AppleBackend(fw.modules)
    assert not backend.on_device("en-US")
    if not on_device:
        with pytest.raises(VoiceError, match="Download English"):
            backend.open("en-US", lambda *a: None)
        assert not any(isinstance(e, tuple) and e[0] == "task" for e in fw.log) and "mic on" not in fw.log


def test_the_macos_backend_asks_once_and_gives_the_reason():
    fw = fake_frameworks(speech_status=0, mic_status=0)
    backend = AppleBackend(fw.modules)
    assert backend.speech_access() == GRANTED and backend.microphone_access() == GRANTED
    assert "speech prompt" in fw.log and "mic prompt" in fw.log
    assert fw.info == voice.USAGE                                    # python from a terminal has no Info.plist reasons
    assert AppleBackend(fake_frameworks(speech_status=1).modules).speech_access() == REFUSED
    assert AppleBackend(fake_frameworks(mic_status=1).modules).microphone_access() == RESTRICTED


def test_the_macos_backend_without_a_microphone_says_so():
    fw = fake_frameworks(mic_rate=0.0)
    with pytest.raises(VoiceError, match="No microphone"):
        AppleBackend(fw.modules).open("en-US", lambda *a: None)


def test_the_macos_backend_without_its_packages_is_unavailable():
    assert AppleBackend(()).problem() == voice.MISSING
