// Voice input on the page (src/terminall/desktop/web/voice.js): the ⌃⇧V key in both modes, one recording at
// a time through a fake bridge, and where the words may go. Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { NOTHING_HEARD, ORB_GAP, START_FAILED, clampLevel, createVoice, isVoiceKey, orbPlacement, orbView, pinTarget, placement,
         voiceKey } from "../../src/terminall/desktop/web/voice.js";

const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

// The bridge's voice calls, as voice.py answers them. Every other bridge call the page has is a spy that
// must never be called: voice input never sends, types or drafts anything.
const SENDS = ["send", "reply", "agent_draft", "command", "answer", "library_stage"];
const SENTENCES = { "en-US": "Add a test for the empty folder case and run the whole suite",
                    "tr-TR": "Boş klasör durumu için bir test ekle ve bütün testleri çalıştır" };

function fakeBridge({ startDelay = null, refuse = null, demo = false } = {}) {
  const b = { calls: [], recs: new Map(), n: 0, sent: [], releaseStart: null };
  for (const name of SENDS) b[name] = (...args) => { b.sent.push([name, ...args]); return Promise.resolve({}); };
  const view = (r) => ({ id: r.id, locale: r.locale, state: r.state, level: r.level, partial: r.partial, text: r.text,
                         message: r.message, seconds: 0, maxSeconds: 60 });
  b.voice_start = (locale) => {
    b.calls.push(["start", locale]);
    if (!SENTENCES[locale]) return Promise.resolve({ error: "Voice input works in English (en-US) and Turkish (tr-TR) only." });
    for (const r of b.recs.values()) if (["idle", "listening", "transcribing"].includes(r.state)) Object.assign(r, { state: "cancelled", partial: "" });
    const r = { id: `rec${++b.n}`, locale, state: "idle", level: 0, partial: "", text: "", message: "", words: 0 };
    b.recs.set(r.id, r);
    const answer = view(r);
    if (refuse) Object.assign(r, refuse);
    else r.state = "listening";                     // the microphone opened by the next question
    if (startDelay) return new Promise((resolve) => { b.releaseStart = () => resolve(answer); });
    return Promise.resolve(answer);
  };
  b.voice_state = (id) => {
    b.calls.push(["state", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve({ error: "This recording has ended or was replaced. Start a new one." });
    if (demo && r.state === "listening") {          // the demo backend: a word at a time
      const words = SENTENCES[r.locale].split(" ");
      r.words = Math.min(words.length, r.words + 1);
      r.partial = words.slice(0, r.words).join(" ");
      r.level = 0.25 + 0.5 * (r.words % 2);
    }
    if (r.state === "transcribing") Object.assign(r, { state: "done", text: r.partial, message: r.partial ? "" : NOTHING_HEARD });
    return Promise.resolve(view(r));
  };
  b.voice_stop = (id) => {
    b.calls.push(["stop", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve({ error: "This recording has ended or was replaced. Start a new one." });
    if (r.state === "idle") Object.assign(r, { state: "done", text: "", message: NOTHING_HEARD });
    else if (r.state === "listening") Object.assign(r, { state: "transcribing", level: 0 });
    return Promise.resolve(view(r));
  };
  b.voice_cancel = (id) => {
    b.calls.push(["cancel", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve({ error: "This recording has ended or was replaced. Start a new one." });
    if (["idle", "listening", "transcribing"].includes(r.state)) Object.assign(r, { state: "cancelled", partial: "", text: "" });
    return Promise.resolve(view(r));
  };
  b.hear = (id, words, level = 0.6) => Object.assign(b.recs.get(id), { partial: words, level });
  return b;
}

// A clock for the polls: a wait ends only when the test ticks, so no timer outlives a test.
function fakeClock() {
  const waiting = [];
  return {
    wait: () => new Promise((r) => waiting.push(r)),
    async tick(times = 1) {
      for (let i = 0; i < times; i++) { await flush(); waiting.splice(0).forEach((r) => r()); await flush(); }
    },
  };
}

const live = [];
function setup(opts = {}) {
  const bridge = fakeBridge(opts);
  const clock = fakeClock();
  const settings = { locale: opts.locale || "en-US", mode: opts.mode || "toggle" };
  const target = opts.target || { kind: "message", key: "row-a", node: {}, name: "acme-api" };
  const texts = [], shots = [];
  const voice = createVoice({ api: bridge, wait: clock.wait, locale: () => settings.locale, mode: () => settings.mode,
                              pin: () => target, onText: (text, t) => texts.push([text, t]), onChange: (s) => shots.push(s) });
  live.push({ voice, bridge });
  return { voice, bridge, clock, settings, texts, shots, target };
}

afterEach(() => {
  for (const { voice, bridge } of live.splice(0)) {
    voice.cancel();                                  // no poll loop is left waiting
    assert.deepEqual(bridge.sent, [], "voice input must never send, type or draft");
  }
});

const down = (extra = {}) => ({ code: "KeyV", key: "V", ctrlKey: true, shiftKey: true, ...extra });
const up = (extra = {}) => ({ code: "KeyV", key: "V", ctrlKey: true, shiftKey: true, ...extra });

test("⌃⇧V is the key, by its place, and no other combination", () => {
  assert.ok(isVoiceKey(down()));
  assert.ok(isVoiceKey(down({ key: "\u0016" })));                    // what Control gives the letter varies
  assert.ok(!isVoiceKey(down({ shiftKey: false })));
  assert.ok(!isVoiceKey(down({ ctrlKey: false })));
  assert.ok(!isVoiceKey(down({ metaKey: true })));                   // ⌘⇧V stays with macOS
  assert.ok(!isVoiceKey(down({ altKey: true })));
  assert.ok(!isVoiceKey(down({ code: "KeyB" })));
});

test("the key rules: toggle, push to talk, Esc, repeats and an input method", () => {
  const ready = { mode: "toggle", phase: "ready", held: false };
  assert.deepEqual(voiceKey("keydown", down(), ready), { action: "start", consume: true });
  assert.deepEqual(voiceKey("keydown", down(), { ...ready, phase: "listening" }), { action: "stop", consume: true });
  assert.deepEqual(voiceKey("keydown", down(), { ...ready, phase: "starting" }), { action: "stop", consume: true });
  assert.deepEqual(voiceKey("keydown", down(), { ...ready, phase: "transcribing" }), { action: null, consume: true });
  assert.deepEqual(voiceKey("keydown", down({ repeat: true }), ready), { action: null, consume: true });   // swallowed, not acted on
  assert.deepEqual(voiceKey("keydown", down({ isComposing: true }), ready), { action: null, consume: false });
  assert.deepEqual(voiceKey("keydown", down({ keyCode: 229 }), ready), { action: null, consume: false });
  assert.deepEqual(voiceKey("keydown", { key: "Escape" }, ready), { action: null, consume: false });     // Esc stays the page's
  for (const phase of ["starting", "listening", "transcribing"]) {
    assert.deepEqual(voiceKey("keydown", { key: "Escape" }, { ...ready, phase }), { action: "cancel", consume: true });
  }
  assert.deepEqual(voiceKey("keyup", up(), { ...ready, phase: "listening" }), { action: null, consume: false });  // toggle: release does nothing

  const held = { mode: "push", phase: "listening", held: true };
  assert.deepEqual(voiceKey("keydown", down(), { ...held, phase: "ready", held: false }), { action: "start", consume: true });
  assert.deepEqual(voiceKey("keydown", down({ repeat: true }), held), { action: null, consume: true });
  assert.deepEqual(voiceKey("keyup", up(), held), { action: "stop", consume: true });
  assert.deepEqual(voiceKey("keyup", { key: "Control", code: "ControlLeft", shiftKey: true }, held), { action: "stop", consume: true });
  assert.deepEqual(voiceKey("keyup", { key: "Shift", code: "ShiftRight", ctrlKey: true }, held), { action: "stop", consume: true });
  assert.deepEqual(voiceKey("keyup", { key: "a", code: "KeyA", ctrlKey: true, shiftKey: true }, held), { action: null, consume: false });
  assert.deepEqual(voiceKey("keyup", up({ isComposing: true }), held), { action: null, consume: false });
  // a lost keyup: the next key arrives with a modifier already let go
  assert.deepEqual(voiceKey("keydown", { key: "a", code: "KeyA", ctrlKey: false, shiftKey: true }, held), { action: "stop", consume: false });
  assert.deepEqual(voiceKey("keydown", { key: "A", code: "KeyA", ctrlKey: true, shiftKey: true }, held), { action: null, consume: false });
});

test("toggle mode: the first press listens, the next stops, and the words go to the pinned field once", async () => {
  const { voice, bridge, clock, texts, target } = setup();
  assert.equal(voice.key("keydown", down()), true);
  assert.equal(voice.snapshot().phase, "starting");
  await flush();
  assert.equal(voice.snapshot().recording, "rec1");
  await clock.tick();
  assert.equal(voice.snapshot().phase, "listening");
  bridge.hear("rec1", "fix the", 0.7);
  await clock.tick();
  assert.equal(voice.snapshot().partial, "fix the");
  assert.equal(voice.snapshot().level, 0.7);
  assert.equal(voice.key("keyup", up()), false);                    // toggle: letting go changes nothing
  assert.equal(voice.snapshot().phase, "listening");
  bridge.hear("rec1", "fix the build");
  assert.equal(voice.key("keydown", down()), true);
  await flush();
  assert.equal(voice.snapshot().phase, "transcribing");
  assert.equal(voice.snapshot().level, 0);
  assert.equal(voice.key("keydown", down()), true);                 // a press while finishing does nothing
  await clock.tick();
  assert.deepEqual(texts, [["fix the build", target]]);
  assert.equal(voice.snapshot().phase, "ready");
  await clock.tick(3);
  assert.equal(texts.length, 1);
  assert.deepEqual(bridge.calls.filter(([c]) => c !== "state").map(([c]) => c), ["start", "stop"]);
});

test("push to talk: hold to listen, and letting go of V or a modifier stops", async () => {
  for (const release of [up(), { key: "Control", code: "ControlLeft", shiftKey: true }, { key: "Shift", code: "ShiftLeft", ctrlKey: true }]) {
    const { voice, bridge, clock, texts } = setup({ mode: "push" });
    assert.equal(voice.key("keydown", down()), true);
    assert.equal(voice.snapshot().held, true);
    await clock.tick();
    for (let i = 0; i < 3; i++) assert.equal(voice.key("keydown", down({ repeat: true })), true);   // the key repeating
    bridge.hear("rec1", "run the tests");
    await clock.tick();
    assert.equal(voice.snapshot().phase, "listening");
    assert.equal(voice.key("keyup", release), true);
    await flush();
    assert.equal(voice.snapshot().phase, "transcribing");
    await clock.tick();
    assert.deepEqual(texts.map(([t]) => t), ["run the tests"]);
    assert.equal(bridge.calls.filter(([c]) => c === "start").length, 1);
  }
});

test("push to talk: a keyup that never comes is caught by the next key, and a blur cancels", async () => {
  const a = setup({ mode: "push" });
  a.voice.key("keydown", down());
  await a.clock.tick();
  a.bridge.hear("rec1", "half a sentence");
  a.voice.key("keydown", { key: "j", code: "KeyJ", ctrlKey: false, shiftKey: false });   // the release was missed
  await a.clock.tick();
  assert.deepEqual(a.texts.map(([t]) => t), ["half a sentence"]);

  const b = setup({ mode: "push" });
  b.voice.key("keydown", down());
  await b.clock.tick();
  b.bridge.hear("rec1", "never finished");
  assert.equal(b.voice.blur(), true);                               // the window lost the focus: no release will come
  assert.equal(b.voice.snapshot().phase, "ready");
  assert.equal(b.voice.snapshot().held, false);
  await flush();
  assert.equal(b.bridge.recs.get("rec1").state, "cancelled");
  await b.clock.tick(2);
  assert.deepEqual(b.texts, []);
  assert.equal(b.voice.key("keyup", up()), false);                  // a late release finds nothing to stop
});

test("Esc cancels: the words are dropped and the microphone released", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "something private");
  assert.equal(voice.key("keydown", { key: "Escape" }), true);
  assert.equal(voice.snapshot().phase, "ready");
  assert.equal(voice.snapshot().partial, "");
  await flush();
  assert.deepEqual(bridge.calls.at(-1), ["cancel", "rec1"]);
  await clock.tick(2);
  assert.deepEqual(texts, []);
  assert.equal(voice.key("keydown", { key: "Escape" }), false);     // with nothing running, Esc is the page's again
});

test("a capture cancelled while it is still starting is cancelled once the bridge answers, and its result dropped", async () => {
  const { voice, bridge, clock, texts } = setup({ startDelay: true });
  voice.key("keydown", down());
  assert.equal(voice.snapshot().phase, "starting");
  assert.equal(voice.key("keydown", { key: "Escape" }), true);      // before voice_start answered
  assert.equal(voice.snapshot().phase, "ready");
  bridge.releaseStart();
  await flush();
  assert.deepEqual(bridge.calls.map(([c]) => c), ["start", "cancel"]);
  assert.equal(bridge.recs.get("rec1").state, "cancelled");
  await clock.tick(2);
  assert.deepEqual(texts, []);
  assert.equal(voice.snapshot().phase, "ready");

  const hidden = setup({ startDelay: true });
  hidden.voice.key("keydown", down());
  hidden.voice.blur();                                              // the page was hidden while starting
  hidden.bridge.releaseStart();
  await flush();
  assert.deepEqual(hidden.bridge.calls.map(([c]) => c), ["start", "cancel"]);
});

test("letting go before the bridge answered stops the recording once it does: nothing heard, nothing inserted", async () => {
  const { voice, bridge, clock, texts } = setup({ mode: "push", startDelay: true });
  voice.key("keydown", down());
  voice.key("keyup", up());
  assert.equal(voice.snapshot().phase, "starting");
  bridge.recs.get("rec1").state = "idle";                           // the microphone hasn't opened yet
  bridge.releaseStart();
  await flush();
  assert.deepEqual(bridge.calls.map(([c]) => c), ["start", "stop"]);
  await clock.tick();
  assert.deepEqual(texts, []);
  assert.equal(voice.snapshot().phase, "ready");
  assert.equal(voice.snapshot().message, NOTHING_HEARD);
  voice.dismiss();
  assert.equal(voice.snapshot().message, "");
});

test("the language is the one in Settings when a recording starts; changing it later doesn't touch that one", async () => {
  const { voice, bridge, clock, settings } = setup({ locale: "tr-TR" });
  voice.key("keydown", down());
  await clock.tick();
  assert.deepEqual(bridge.calls[0], ["start", "tr-TR"]);
  assert.equal(voice.snapshot().locale, "tr-TR");
  settings.locale = "en-US";
  await clock.tick();
  assert.equal(voice.snapshot().locale, "tr-TR");
  voice.key("keydown", down());                                     // stop
  await clock.tick();
  voice.key("keydown", down());                                     // the next one is in English
  await flush();
  assert.deepEqual(bridge.calls.filter(([c]) => c === "start"), [["start", "tr-TR"], ["start", "en-US"]]);
  assert.equal(voice.snapshot().locale, "en-US");
});

test("the mode a recording started in holds until it ends", async () => {
  const { voice, clock, settings } = setup({ mode: "toggle" });
  voice.key("keydown", down());
  await clock.tick();
  settings.mode = "push";
  assert.equal(voice.key("keyup", up()), false);                    // still toggle: letting go doesn't stop it
  assert.equal(voice.snapshot().phase, "listening");
  assert.equal(voice.snapshot().mode, "toggle");
});

test("refusals keep the bridge's message: not allowed, a language to download, an error", async () => {
  const download = "Turkish isn't available for on-device dictation on this Mac. Download Turkish under System Settings › Keyboard › Dictation, then try again. terminALL never sends your voice to a server.";
  for (const [state, message] of [["denied", "terminALL isn't allowed to use the microphone. Allow it in System Settings › Privacy & Security › Microphone, then try again."],
                                  ["unavailable", download], ["error", "Voice input stopped: the device went away"]]) {
    const { voice, clock, texts } = setup({ locale: "tr-TR", refuse: { state, message } });
    voice.key("keydown", down());
    await clock.tick();
    assert.equal(voice.snapshot().phase, state);
    assert.equal(voice.snapshot().message, message);
    await clock.tick(2);
    assert.deepEqual(texts, []);
    assert.equal(voice.key("keydown", { key: "Escape" }), false);    // nothing runs: Esc is the page's
    voice.dismiss();
    assert.equal(voice.snapshot().phase, "ready");
  }
  const wrong = setup({ locale: "fr-FR" });                         // a bare {error} from voice_start
  wrong.voice.key("keydown", down());
  await flush();
  assert.equal(wrong.voice.snapshot().phase, "error");
  assert.match(wrong.voice.snapshot().message, /English \(en-US\) and Turkish/);

  const broken = setup();
  broken.bridge.voice_start = () => Promise.reject(new Error("bridge gone"));
  broken.voice.key("keydown", down());
  await flush();
  assert.deepEqual([broken.voice.snapshot().phase, broken.voice.snapshot().message], ["error", START_FAILED]);
});

test("the state transitions the orb is drawn from", async () => {
  const { voice, bridge, clock, shots } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "hello");
  await clock.tick();
  voice.key("keydown", down());
  await clock.tick();
  const phases = shots.map((s) => s.phase).filter((p, i, all) => p !== all[i - 1]);
  assert.deepEqual(phases, ["starting", "listening", "transcribing", "ready"]);
  assert.ok(shots.some((s) => s.phase === "listening" && s.level === 0.6));
  assert.ok(shots.filter((s) => s.phase !== "listening").every((s) => s.level === 0));
});

test("a stale or replaced recording's answers are dropped, and an unknown id ends with the bridge's message", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  // an answer about another recording (an old id) arrives: ignored
  const real = bridge.voice_state;
  bridge.voice_state = (id) => Promise.resolve({ id: "rec0", state: "done", text: "old words", partial: "", level: 0, message: "" });
  await clock.tick();
  assert.deepEqual(texts, []);
  assert.equal(voice.snapshot().phase, "listening");
  bridge.voice_state = real;
  // the recording is replaced elsewhere (cancelled by the bridge): it ends with nothing inserted
  bridge.recs.get("rec1").state = "cancelled";
  await clock.tick();
  assert.equal(voice.snapshot().phase, "ready");
  assert.deepEqual(texts, []);
  // the bridge forgot the id
  voice.key("keydown", down());
  await clock.tick();
  bridge.recs.delete("rec2");
  await clock.tick();
  assert.equal(voice.snapshot().phase, "error");
  assert.match(voice.snapshot().message, /ended or was replaced/);
  assert.deepEqual(texts, []);
});

test("an answer that arrives after a cancel never inserts", async () => {
  const { voice, bridge, clock, texts } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "too late");
  let answer;
  bridge.voice_state = () => new Promise((r) => { answer = r; });
  await clock.tick();                                               // a question is out
  voice.cancel();
  answer({ id: "rec1", state: "done", text: "too late", partial: "", level: 0, message: "" });
  await flush();
  assert.deepEqual(texts, []);
  assert.equal(voice.snapshot().phase, "ready");
});

test("the demo: the made-up sentence arrives a word at a time, in English and Turkish, and goes into the field", async () => {
  for (const locale of ["en-US", "tr-TR"]) {
    const { voice, clock, texts, shots, target } = setup({ demo: true, locale });
    voice.click();                                                  // the ring, not the key
    await clock.tick(5);
    const partials = shots.filter((s) => s.phase === "listening" && s.partial).map((s) => s.partial);
    const words = SENTENCES[locale].split(" ");
    assert.ok(partials.length >= 3);
    partials.forEach((p, i) => assert.equal(p, words.slice(0, i + 1).join(" ")));    // one more word each time
    assert.ok(shots.some((s) => s.phase === "listening" && s.level > 0));
    await clock.tick(20);
    voice.click();
    await clock.tick();
    assert.deepEqual(texts, [[SENTENCES[locale], target]]);
  }
});

test("the field is pinned when the recording starts", () => {
  const message = { id: "message" }, area = { id: "reply" }, request = { id: "agent" }, other = { id: "elsewhere" };
  const now = { selected: "row-a", selectedName: "acme-api", message, reply: { node: area, key: "row-b", name: "mobile-app" }, agent: request };
  assert.deepEqual(pinTarget(message, now), { kind: "message", key: "row-a", node: message, name: "acme-api" });
  assert.deepEqual(pinTarget(area, now), { kind: "reply", key: "row-b", node: area, name: "mobile-app" });
  assert.deepEqual(pinTarget(request, now), { kind: "agent", key: null, node: request, name: "General Agent Chat" });
  assert.deepEqual(pinTarget(other, now), { kind: "message", key: "row-a", node: message, name: "acme-api" });   // the selected row's prompt
  assert.deepEqual(pinTarget(null, { ...now, reply: null, agent: null }).kind, "message");
});

test("the words go in only where they were dictated for, never into another session", () => {
  const message = { isConnected: true }, area = { isConnected: true }, request = { isConnected: true };
  const now = { selected: "row-a", message, reply: { node: area, key: "row-b" }, agent: request };
  const m = { kind: "message", key: "row-a", node: message };
  assert.equal(placement(m, now), "insert");
  assert.equal(placement(m, { ...now, selected: "row-c" }), "offer");            // the field writes to another row now
  assert.equal(placement({ ...m, key: null }, { ...now, selected: null }), "insert");
  const r = { kind: "reply", key: "row-b", node: area };
  assert.equal(placement(r, now), "insert");
  assert.equal(placement(r, { ...now, reply: null }), "offer");                  // the view closed
  assert.equal(placement(r, { ...now, reply: { node: area, key: "row-c" } }), "offer");
  assert.equal(placement(r, { ...now, reply: { node: { isConnected: true }, key: "row-b" } }), "offer");   // opened again: a new field
  const a = { kind: "agent", key: null, node: request };
  assert.equal(placement(a, now), "insert");
  assert.equal(placement(a, { ...now, agent: null }), "offer");
  assert.equal(placement({ ...a, node: { isConnected: false } }, { ...now, agent: { isConnected: false } }), "offer");
  assert.equal(placement(null, now), "offer");
});

// ------------------------------------------------------------------ the dictation orb
test("the orb shows while a recording runs and after a problem, and is gone otherwise", () => {
  for (const phase of ["starting", "listening", "transcribing", "error", "denied", "unavailable"]) {
    assert.equal(orbView({ phase }).visible, true, phase);
    assert.equal(orbView({ phase }).state, phase);
  }
  for (const phase of ["ready", undefined]) {
    assert.deepEqual(orbView({ phase, message: "Nothing was heard." }), { visible: false, state: "hidden", level: 0, partial: "",
                                                                         message: "", cancel: false, actions: [] });
  }
  assert.equal(orbView(null).visible, false);
  assert.equal(orbView({ phase: "listening" }).cancel, true);
  assert.equal(orbView({ phase: "transcribing" }).cancel, true);
  assert.equal(orbView({ phase: "error" }).cancel, false);
});

test("the level is clamped, and moves the orb only while listening", () => {
  assert.deepEqual([-1, 0, 0.42, 1, 7, NaN, "0.5", null, undefined].map(clampLevel), [0, 0, 0.42, 1, 1, 0, 0.5, 0, 0]);
  assert.equal(orbView({ phase: "listening", level: 3 }).level, 1);
  assert.equal(orbView({ phase: "transcribing", level: 0.8 }).level, 0);
  assert.equal(orbView({ phase: "starting", level: 0.8 }).level, 0);
});

test("the words heard so far show while listening and transcribing only", () => {
  assert.equal(orbView({ phase: "listening", partial: "fix the" }).partial, "fix the");
  assert.equal(orbView({ phase: "transcribing", partial: "fix the build" }).partial, "fix the build");
  assert.equal(orbView({ phase: "starting", partial: "old" }).partial, "");
  assert.equal(orbView({ phase: "error", partial: "old", message: "x" }).partial, "");
});

test("a problem keeps the bridge's own words and offers Try again and Close", () => {
  const denied = orbView({ phase: "denied", message: "Allow terminALL under Privacy & Security › Speech Recognition." });
  assert.equal(denied.message, "Allow terminALL under Privacy & Security › Speech Recognition.");
  assert.deepEqual(denied.actions, ["retry", "dismiss"]);
  assert.equal(orbView({ phase: "error" }).message, START_FAILED);              // no words from the bridge: ours
  assert.deepEqual(orbView({ phase: "listening" }).actions, []);
});

test("cancelling while listening or while transcribing hides the orb, and a late result is dropped", async () => {
  for (const when of ["listening", "transcribing"]) {
    const { voice, bridge, clock, texts, shots } = setup();
    voice.key("keydown", down());
    await clock.tick();
    bridge.hear("rec1", "never mind");
    await clock.tick();
    if (when === "transcribing") {
      let answer;
      bridge.voice_stop = () => new Promise((r) => { answer = r; });
      voice.key("keydown", down());                                  // stop: the last words are being finished
      await flush();
      assert.equal(voice.snapshot().phase, "transcribing");
      voice.cancel();
      answer({ id: "rec1", state: "done", text: "never mind", partial: "", level: 0, message: "" });
    } else {
      assert.equal(orbView(voice.snapshot()).visible, true);
      voice.cancel();
    }
    await clock.tick();
    await flush();
    assert.deepEqual(texts, [], when);
    assert.equal(orbView(shots.at(-1)).visible, false, when);
    assert.ok(bridge.calls.some(([c]) => c === "cancel"), when);
  }
});

test("a finished recording puts its words in once and hides the orb; nothing is ever sent", async () => {
  const { voice, bridge, clock, texts, shots, target } = setup();
  voice.key("keydown", down());
  await clock.tick();
  bridge.hear("rec1", "add a retry", 0.9);
  await clock.tick();
  assert.equal(orbView(voice.snapshot()).level, 0.9);
  voice.key("keydown", down());
  await clock.tick();
  await clock.tick();
  assert.deepEqual(texts, [["add a retry", target]]);
  assert.equal(orbView(shots.at(-1)).visible, false);
  assert.deepEqual(bridge.sent, []);
});

test("the orb sits centred above its field, beside it when there is no room, never over it", () => {
  const view = { width: 1440, height: 900, top: 40 };
  const stack = { width: 440, height: 360 };
  const field = { left: 300, right: 1100, top: 800, bottom: 850 };
  const above = orbPlacement(field, view, stack);
  assert.equal(above.where, "above");
  assert.equal(above.scale, 1);
  assert.equal(above.left, 700 - 220);                                    // centred on the field
  assert.equal(above.top + stack.height, field.top - ORB_GAP);           // just above it
  const high = orbPlacement({ ...field, top: 120, bottom: 170 }, view, stack);   // a field near the top: below it
  assert.equal(high.where, "below");
  assert.ok(high.top >= 170 + ORB_GAP);
  const short = orbPlacement({ ...field, top: 300, bottom: 340 }, { width: 960, height: 520, top: 40 }, stack);
  assert.ok(short.scale < 1);                                             // a short window: smaller, still beside it
  const h = stack.height * short.scale;
  assert.ok(short.top + h <= 300 - ORB_GAP + 0.01 || short.top >= 340 + ORB_GAP - 0.01, "never over the field");
  const none = orbPlacement(null, view, stack);                          // no field shown: centred under the header
  assert.equal(none.where, "free");
  assert.equal(none.left, 720 - 220);
  const edge = orbPlacement({ left: 0, right: 100, top: 800, bottom: 850 }, view, stack);
  assert.equal(edge.left, ORB_GAP);                                       // kept inside the window
});
