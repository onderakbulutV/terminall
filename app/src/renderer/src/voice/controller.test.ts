// The recording controller through a fake main process: ⌃⇧V in both modes, one recording at a time, cancels,
// refusals, stale answers and the demo's sentence. Ported from the Python window's tests/js/voice.test.mjs.
import { afterEach, expect, test } from "vitest";
import type { VoiceMode } from "@shared/settings";
import { createVoice, type VoiceController, type VoiceSnapshot } from "./controller";
import { dictationView } from "./dictationView";
import { NOTHING_HEARD, START_FAILED } from "./phases";
import { fakeBridge, fakeClock, flush, SENTENCES, type FakeBridge } from "./voiceTesting";

interface Target { kind: string; key?: string; node: unknown; name?: string }

const live: { voice: VoiceController<unknown, Target>; bridge: FakeBridge }[] = [];

function setup(opts: { locale?: string; mode?: VoiceMode; startDelay?: boolean; refuse?: object; demo?: boolean } = {}) {
  const bridge = fakeBridge({ startDelay: opts.startDelay ?? false, refuse: opts.refuse ?? null, demo: opts.demo ?? false });
  const clock = fakeClock();
  const settings = { locale: opts.locale ?? "en-US", mode: opts.mode ?? ("toggle" as VoiceMode) };
  const target: Target = { kind: "message", key: "row-a", node: {}, name: "acme-api" };
  const texts: [string, Target][] = [];
  const shots: VoiceSnapshot<Target>[] = [];
  const voice = createVoice<unknown, Target>({ api: bridge, wait: clock.wait, locale: () => settings.locale, mode: () => settings.mode,
    pin: () => target, onText: (text, t) => texts.push([text, t]), onChange: (s) => shots.push(s) });
  live.push({ voice, bridge });
  return { voice, bridge, clock, settings, texts, shots, target };
}

afterEach(() => {
  for (const { voice, bridge } of live.splice(0)) {
    voice.cancel();                                  // no poll loop is left waiting
    expect(bridge.sent, "voice input must never send, type or draft").toEqual([]);
  }
});

const down = (extra = {}) => ({ code: "KeyV", key: "V", ctrlKey: true, shiftKey: true, ...extra });
const up = down;
const kinds = (b: FakeBridge, skip = "") => b.calls.map(([c]) => c).filter((c) => c !== skip);

test("toggle mode: the first press listens, the next stops, and the words go to the pinned field once", async () => {
  const { voice, bridge, clock, texts, target } = setup();
  expect(voice.key("keydown", down())).toBe(true);
  expect(voice.snapshot().phase).toBe("starting");
  await flush();
  expect(voice.snapshot().recording).toBe("rec1");
  await clock.tick();
  expect(voice.snapshot().phase).toBe("listening");
  bridge.hear("rec1", "fix the", 0.7);
  await clock.tick();
  expect(voice.snapshot().partial).toBe("fix the");
  expect(voice.snapshot().level).toBe(0.7);
  expect(voice.key("keyup", up())).toBe(false);                      // toggle: letting go changes nothing
  expect(voice.snapshot().phase).toBe("listening");
  bridge.hear("rec1", "fix the build");
  expect(voice.key("keydown", down())).toBe(true);
  await flush();
  expect(voice.snapshot().phase).toBe("transcribing");
  expect(voice.snapshot().level).toBe(0);
  expect(voice.key("keydown", down())).toBe(true);                   // a press while finishing does nothing
  await clock.tick();
  expect(texts).toEqual([["fix the build", target]]);
  expect(voice.snapshot().phase).toBe("ready");
  await clock.tick(3);
  expect(texts.length).toBe(1);
  expect(kinds(bridge, "state")).toEqual(["start", "stop"]);
});

test("hold to talk: hold to listen, and letting go of V or a modifier stops", async () => {
  for (const release of [up(), { key: "Control", code: "ControlLeft", shiftKey: true }, { key: "Shift", code: "ShiftLeft", ctrlKey: true }]) {
    const { voice, bridge, clock, texts } = setup({ mode: "push" });
    expect(voice.key("keydown", down())).toBe(true);
    expect(voice.snapshot().held).toBe(true);
    await clock.tick();
    for (let i = 0; i < 3; i++) expect(voice.key("keydown", down({ repeat: true }))).toBe(true);   // the key repeating
    bridge.hear("rec1", "run the tests");
    await clock.tick();
    expect(voice.snapshot().phase).toBe("listening");
    expect(voice.key("keyup", release)).toBe(true);
    await flush();
    expect(voice.snapshot().phase).toBe("transcribing");
    await clock.tick();
    expect(texts.map(([t]) => t)).toEqual(["run the tests"]);
    expect(kinds(bridge).filter((c) => c === "start").length).toBe(1);
  }
});

test("hold to talk: a keyup that never comes is caught by the next key, and a blur cancels", async () => {
  const a = setup({ mode: "push" });
  a.voice.key("keydown", down());
  await a.clock.tick();
  a.bridge.hear("rec1", "half a sentence");
  a.voice.key("keydown", { key: "j", code: "KeyJ", ctrlKey: false, shiftKey: false });   // the release was missed
  await a.clock.tick();
  expect(a.texts.map(([t]) => t)).toEqual(["half a sentence"]);

  const b = setup({ mode: "push" });
  b.voice.key("keydown", down());
  await b.clock.tick();
  b.bridge.hear("rec1", "never finished");
  expect(b.voice.blur()).toBe(true);                                 // the window lost the focus: no release will come
  expect(b.voice.snapshot().phase).toBe("ready");
  expect(b.voice.snapshot().held).toBe(false);
  await flush();
  expect(b.bridge.recs.get("rec1")!.state).toBe("cancelled");
  await b.clock.tick(2);
  expect(b.texts).toEqual([]);
  expect(b.voice.key("keyup", up())).toBe(false);                    // a late release finds nothing to stop
});

test("Esc cancels: the words are dropped and the microphone released", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "something private");
  expect(voice.key("keydown", { key: "Escape" })).toBe(true);
  expect(voice.snapshot().phase).toBe("ready");
  expect(voice.snapshot().partial).toBe("");
  await flush();
  expect(bridge.calls.at(-1)).toEqual(["cancel", "rec1"]);
  await clock.tick(2);
  expect(texts).toEqual([]);
  expect(voice.key("keydown", { key: "Escape" })).toBe(false);       // with nothing running, Esc is the page's again
});

test("a recording cancelled while it is still starting is cancelled once the main process answers, and its result dropped", async () => {
  const { voice, bridge, clock, texts } = setup({ startDelay: true });
  voice.key("keydown", down());
  expect(voice.snapshot().phase).toBe("starting");
  expect(voice.key("keydown", { key: "Escape" })).toBe(true);        // before start answered
  expect(voice.snapshot().phase).toBe("ready");
  bridge.releaseStart!();
  await flush();
  expect(kinds(bridge)).toEqual(["start", "cancel"]);
  expect(bridge.recs.get("rec1")!.state).toBe("cancelled");
  await clock.tick(2);
  expect(texts).toEqual([]);
  expect(voice.snapshot().phase).toBe("ready");

  const hidden = setup({ startDelay: true });
  hidden.voice.key("keydown", down());
  hidden.voice.blur();                                               // the page was hidden while starting
  hidden.bridge.releaseStart!();
  await flush();
  expect(kinds(hidden.bridge)).toEqual(["start", "cancel"]);
});

test("letting go before the main process answered stops the recording once it does: nothing heard, nothing inserted", async () => {
  const { voice, bridge, clock, texts } = setup({ mode: "push", startDelay: true });
  voice.key("keydown", down());
  voice.key("keyup", up());
  expect(voice.snapshot().phase).toBe("starting");
  bridge.recs.get("rec1")!.state = "idle";                           // the microphone hasn't opened yet
  bridge.releaseStart!();
  await flush();
  expect(kinds(bridge)).toEqual(["start", "stop"]);
  await clock.tick();
  expect(texts).toEqual([]);
  expect(voice.snapshot().phase).toBe("ready");
  expect(voice.snapshot().message).toBe(NOTHING_HEARD);
  voice.dismiss();
  expect(voice.snapshot().message).toBe("");
});

test("the language is the one in Settings when a recording starts; changing it later doesn't touch that one", async () => {
  const { voice, bridge, clock, settings } = setup({ locale: "tr-TR" });
  voice.key("keydown", down());
  await clock.tick();
  expect(bridge.calls[0]).toEqual(["start", "tr-TR"]);
  expect(voice.snapshot().locale).toBe("tr-TR");
  settings.locale = "en-US";
  await clock.tick();
  expect(voice.snapshot().locale).toBe("tr-TR");
  voice.key("keydown", down());                                      // stop
  await clock.tick();
  voice.key("keydown", down());                                      // the next one is in English
  await flush();
  expect(bridge.calls.filter(([c]) => c === "start")).toEqual([["start", "tr-TR"], ["start", "en-US"]]);
  expect(voice.snapshot().locale).toBe("en-US");
});

test("the mode a recording started in holds until it ends", async () => {
  const { voice, clock, settings } = setup({ mode: "toggle" });
  voice.key("keydown", down());
  await clock.tick();
  settings.mode = "push";
  expect(voice.key("keyup", up())).toBe(false);                      // still toggle: letting go doesn't stop it
  expect(voice.snapshot().phase).toBe("listening");
  expect(voice.snapshot().mode).toBe("toggle");
});

test("refusals keep the main process's message: not allowed, a language to download, an error", async () => {
  const download = "Turkish isn't available for on-device dictation on this Mac. Download Turkish under System Settings › Keyboard › Dictation, then try again. terminALL never sends your voice to a server.";
  for (const [state, message] of [["denied", "terminALL isn't allowed to use the microphone. Allow it in System Settings › Privacy & Security › Microphone, then try again."],
    ["unavailable", download], ["error", "Voice input stopped: the device went away"]]) {
    const { voice, clock, texts } = setup({ locale: "tr-TR", refuse: { state, message } });
    voice.key("keydown", down());
    await clock.tick();
    expect(voice.snapshot().phase).toBe(state);
    expect(voice.snapshot().message).toBe(message);
    await clock.tick(2);
    expect(texts).toEqual([]);
    expect(voice.key("keydown", { key: "Escape" })).toBe(false);     // nothing runs: Esc is the page's
    voice.dismiss();
    expect(voice.snapshot().phase).toBe("ready");
  }
  const wrong = setup({ locale: "fr-FR" });                          // a bare {error} from start
  wrong.voice.key("keydown", down());
  await flush();
  expect(wrong.voice.snapshot().phase).toBe("error");
  expect(wrong.voice.snapshot().message).toMatch(/English \(en-US\) and Turkish/);

  const broken = setup();
  broken.bridge.start = () => Promise.reject(new Error("bridge gone"));
  broken.voice.key("keydown", down());
  await flush();
  expect([broken.voice.snapshot().phase, broken.voice.snapshot().message]).toEqual(["error", START_FAILED]);
});

test("the state transitions dictation is drawn from", async () => {
  const { voice, bridge, clock, shots } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "hello");
  await clock.tick();
  voice.key("keydown", down());
  await clock.tick();
  const phases = shots.map((s) => s.phase).filter((p, i, all) => p !== all[i - 1]);
  expect(phases).toEqual(["starting", "listening", "transcribing", "ready"]);
  expect(shots.some((s) => s.phase === "listening" && s.level === 0.6)).toBe(true);
  expect(shots.filter((s) => s.phase !== "listening").every((s) => s.level === 0)).toBe(true);
});

test("a stale or replaced recording's answers are dropped, and an unknown id ends with the main process's message", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  const real = bridge.state;                                         // an answer about another recording: ignored
  bridge.state = () => Promise.resolve({ id: "rec0", locale: "en-US", state: "done", text: "old words", partial: "", level: 0,
    message: "", seconds: 0, maxSeconds: 60 });
  await clock.tick();
  expect(texts).toEqual([]);
  expect(voice.snapshot().phase).toBe("listening");
  bridge.state = real;
  bridge.recs.get("rec1")!.state = "cancelled";                      // replaced elsewhere: it ends with nothing inserted
  await clock.tick();
  expect(voice.snapshot().phase).toBe("ready");
  expect(texts).toEqual([]);
  voice.key("keydown", down());                                      // the main process forgot the id
  await clock.tick();
  bridge.recs.delete("rec2");
  await clock.tick();
  expect(voice.snapshot().phase).toBe("error");
  expect(voice.snapshot().message).toMatch(/ended or was replaced/);
  expect(texts).toEqual([]);
});

test("an answer that arrives after a cancel never inserts", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "too late");
  let answer: (r: unknown) => void = () => {};
  bridge.state = () => new Promise((r) => { answer = r as typeof answer; });
  await clock.tick();                                                // a question is out
  voice.cancel();
  answer({ id: "rec1", state: "done", text: "too late", partial: "", level: 0, message: "" });
  await flush();
  expect(texts).toEqual([]);
  expect(voice.snapshot().phase).toBe("ready");
});

test("the demo: the made-up sentence arrives a word at a time, in English and Turkish, and goes into the field", async () => {
  for (const locale of ["en-US", "tr-TR"]) {
    const { voice, clock, texts, shots, target } = setup({ demo: true, locale });
    void voice.click();                                              // the microphone, not the key
    await clock.tick(5);
    const partials = shots.filter((s) => s.phase === "listening" && s.partial).map((s) => s.partial);
    const words = SENTENCES[locale].split(" ");
    expect(partials.length).toBeGreaterThanOrEqual(3);
    partials.forEach((p, i) => expect(p).toBe(words.slice(0, i + 1).join(" ")));   // one more word each time
    expect(shots.some((s) => s.phase === "listening" && s.level > 0)).toBe(true);
    await clock.tick(20);
    void voice.click();
    await clock.tick();
    expect(texts).toEqual([[SENTENCES[locale], target]]);
  }
});

test("a field's microphone dictates into that field, wherever the cursor is", async () => {
  const pinned: unknown[] = [];
  const bridge = fakeBridge();
  const clock = fakeClock();
  const voice = createVoice<unknown, Target>({ api: bridge, wait: clock.wait,
    pin: (field) => { pinned.push(field); return { kind: "field", node: field }; } });
  live.push({ voice, bridge });
  const field = { id: "agent-message" };
  void voice.click(field);
  await clock.tick();
  expect(pinned).toEqual([field]);
  expect(voice.snapshot().target!.node).toBe(field);
  void voice.click(field);                                           // the same microphone again: stop
  await clock.tick();
  expect(pinned).toEqual([field]);                                   // one recording, pinned once
});

test("cancelling while listening or while transcribing hides the bar, and a late result is dropped", async () => {
  for (const when of ["listening", "transcribing"]) {
    const { voice, bridge, clock, texts, shots } = setup();
    voice.key("keydown", down());
    await clock.tick();
    bridge.hear("rec1", "never mind");
    await clock.tick();
    if (when === "transcribing") {
      let answer: (r: unknown) => void = () => {};
      bridge.stop = () => new Promise((r) => { answer = r as typeof answer; });
      voice.key("keydown", down());                                  // stop: the last words are being finished
      await flush();
      expect(voice.snapshot().phase).toBe("transcribing");
      voice.cancel();
      answer({ id: "rec1", state: "done", text: "never mind", partial: "", level: 0, message: "" });
    } else {
      expect(dictationView(voice.snapshot()).bar).toBe(true);
      voice.cancel();
    }
    await clock.tick();
    await flush();
    expect(texts, when).toEqual([]);
    expect(dictationView(shots.at(-1)).bar, when).toBe(false);
    expect(bridge.calls.some(([c]) => c === "cancel"), when).toBe(true);
  }
});

test("Done (stop) puts the words in once and hides the bar; nothing is ever sent", async () => {
  const { voice, bridge, clock, texts, shots, target } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "add a retry", 0.9);
  await clock.tick();
  expect(dictationView(voice.snapshot()).level).toBe(0.9);
  void voice.stop();                                                 // the bar's Done
  await clock.tick();
  await clock.tick();
  expect(texts).toEqual([["add a retry", target]]);
  expect(dictationView(shots.at(-1)).bar).toBe(false);
  expect(bridge.sent).toEqual([]);
});
