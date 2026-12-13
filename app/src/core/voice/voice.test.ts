// Voice input with a fake engine and a manual clock: no microphone is opened and macOS asks nothing.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEMO_SENTENCES, DemoEngine } from "./demoEngine";
import { FakeEngine, ManualClock } from "./fakes";
import { CLOSED, NOTHING_HEARD, UNKNOWN, WRONG_LOCALE } from "./messages";
import { isVoiceLocale, isVoiceMode, pickLocale, voiceOptions, type VoiceLocale } from "./options";
import { KEPT, Voice, type VoiceReply, type VoiceView } from "./voice";

function made(options: { maxListen?: number; finalWait?: number } = {}) {
  const engine = new FakeEngine();
  const clock = new ManualClock();
  let n = 0;
  const voice = new Voice({ engine, clock, newId: () => `r${++n}`, ...options });
  return { voice, engine, clock };
}

/** A recording that is listening, as the helper would leave it once the microphone is open. */
function listening(locale: VoiceLocale = "en-US", options: { maxListen?: number; finalWait?: number } = {}) {
  const parts = made(options);
  const id = view(parts.voice.start(locale)).id;
  parts.engine.report({ id, kind: "listening" });
  expect(view(parts.voice.state(id)).state).toBe("listening");
  return { ...parts, id };
}

function view(reply: VoiceReply): VoiceView {
  if ("error" in reply) throw new Error(reply.error);
  return reply;
}

describe("Voice", () => {
  it.each([["en-US", "add a test"], ["tr-TR", "bir test ekle"]] as const)(
    "listens in %s, reports the level and the words, and gives the final text", (locale, said) => {
      const { voice, engine, clock, id } = listening(locale);
      expect(engine.calls).toEqual([`start ${id} ${locale}`]);
      engine.report({ id, kind: "level", level: 0.42 });
      engine.report({ id, kind: "partial", text: ` ${said.split(" ")[0]} ` });
      clock.advance(2.04);
      expect(voice.state(id)).toEqual({ id, locale, state: "listening", level: 0.42, partial: said.split(" ")[0],
        text: "", message: "", seconds: 2, maxSeconds: 60 });

      const stopped = view(voice.stop(id));
      expect([stopped.state, stopped.level]).toEqual(["transcribing", 0]);
      expect(engine.calls).toEqual([`start ${id} ${locale}`, `stop ${id}`]);   // the microphone goes at once
      engine.report({ id, kind: "level", level: 0.9 });                         // a late buffer doesn't move the meter
      engine.report({ id, kind: "final", text: said });
      expect(view(voice.state(id))).toMatchObject({ state: "done", text: said, partial: said, message: "", level: 0 });
      expect(view(voice.stop(id)).state).toBe("done");                         // stopping again changes nothing
    });

  it("cancel drops the text and releases the microphone, also while transcribing", () => {
    let { voice, engine, id } = listening();
    engine.report({ id, kind: "partial", text: "secret words" });
    expect(view(voice.cancel(id))).toMatchObject({ state: "cancelled", partial: "", text: "" });
    expect(engine.calls).toContain(`cancel ${id}`);
    engine.report({ id, kind: "final", text: "secret words" });               // the recognizer answers late: dropped
    expect(view(voice.state(id))).toMatchObject({ state: "cancelled", text: "" });

    ({ voice, engine, id } = listening());
    voice.stop(id);
    engine.report({ id, kind: "partial", text: "half" });
    expect(view(voice.cancel(id)).state).toBe("cancelled");
    expect(view(voice.state(id)).text).toBe("");
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);
  });

  it.each([
    ["denied", "terminALL isn't allowed to use the microphone."],
    ["unavailable", "Download English under System Settings › Keyboard › Dictation, then try again."],
    ["error", "No microphone was found."],
  ] as const)("a recording the helper refuses ends %s with its message, never listening", (state, message) => {
    const { voice, engine } = made();
    const id = view(voice.start("en-US")).id;
    engine.report({ id, kind: "refused", state, message });
    expect(view(voice.state(id))).toMatchObject({ state, message, text: "" });
    engine.report({ id, kind: "listening" });                                  // too late: it ended
    expect(view(voice.state(id)).state).toBe(state);
  });

  it.each(["de-DE", "en", "tr_TR", "EN-US", "", null, undefined, 7, ["en-US"], "toString", "__proto__"])(
    "accepts only English and Turkish, not %j", (locale) => {
      const { voice, engine } = made();
      expect(voice.start(locale)).toEqual({ error: WRONG_LOCALE });
      expect(engine.calls).toEqual([]);
    });

  it("stops listening by itself after the longest recording", () => {
    const { voice, engine, clock, id } = listening("en-US", { maxListen: 0.5 });
    clock.advance(0.4);
    expect(view(voice.state(id)).state).toBe("listening");
    clock.advance(0.1);
    expect(engine.calls.at(-1)).toBe(`stop ${id}`);
    expect(view(voice.state(id))).toMatchObject({ state: "transcribing", message: "Stopped listening after 0.5 seconds.",
      seconds: 0.5, maxSeconds: 0.5 });
    engine.report({ id, kind: "final", text: "run the tests" });
    expect(view(voice.state(id))).toMatchObject({ state: "done", text: "run the tests",
      message: "Stopped listening after 0.5 seconds." });
  });

  it("keeps the words heard when the final text never comes", () => {
    const { voice, engine, clock, id } = listening("en-US", { finalWait: 0.05 });
    engine.report({ id, kind: "partial", text: "run the tests" });
    voice.stop(id);
    clock.advance(0.05);
    expect(view(voice.state(id))).toMatchObject({ state: "done", text: "run the tests" });
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);                        // the recognizer is let go
  });

  it("ends a recording that heard nothing with empty text", () => {
    const { voice, engine, clock, id } = listening();
    voice.stop(id);
    clock.advance(8);
    expect(view(voice.state(id))).toMatchObject({ state: "done", text: "", message: NOTHING_HEARD });
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);
  });

  it("releases the microphone on close, and starts nothing after", () => {
    const { voice, engine, id } = listening();
    voice.close();
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);
    expect(engine.closed).toBe(true);
    expect(view(voice.state(id))).toMatchObject({ state: "cancelled", message: CLOSED });
    voice.close();                                                             // safe twice
    expect(voice.start("en-US")).toEqual({ error: CLOSED });
  });

  it("replaces the running recording with a new one", () => {
    const { voice, engine, id: old } = listening();
    engine.report({ id: old, kind: "partial", text: "old words" });
    const id = view(voice.start("tr-TR")).id;
    expect(engine.calls.slice(-2)).toEqual([`cancel ${old}`, `start ${id} tr-TR`]);
    expect(view(voice.state(old))).toMatchObject({ state: "cancelled", text: "" });
    engine.report({ id, kind: "listening" });
    engine.report({ id: old, kind: "partial", text: "stray words" });          // the old one's late words go nowhere
    expect(view(voice.stop(old)).state).toBe("cancelled");                    // the old id can't stop the new one
    expect(view(voice.state(id))).toMatchObject({ state: "listening", partial: "" });
  });

  it("refuses unknown and forgotten ids", () => {
    const { voice } = made();
    for (const id of ["nope", "", "../x", null, 3, {}]) {
      expect(voice.stop(id)).toEqual({ error: UNKNOWN });
      expect(voice.cancel(id)).toEqual({ error: UNKNOWN });
      expect(voice.state(id)).toEqual({ error: UNKNOWN });
    }
    const first = view(voice.start("en-US")).id;
    for (let i = 0; i < KEPT + 1; i++) voice.cancel(view(voice.start("en-US")).id);
    expect(voice.state(first)).toEqual({ error: UNKNOWN });                   // only the last few ended ones are kept
  });

  it("never leaves the microphone open when stopped or cancelled before it opened", () => {
    let { voice, engine } = made();
    let id = view(voice.start("en-US")).id;
    expect(view(voice.state(id)).state).toBe("idle");
    expect(view(voice.cancel(id)).state).toBe("cancelled");
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);
    engine.report({ id, kind: "listening" });                                  // the helper opened it anyway
    expect(view(voice.state(id)).state).toBe("cancelled");

    ({ voice, engine } = made());
    id = view(voice.start("en-US")).id;                                        // the permission prompt is still up
    expect(view(voice.stop(id))).toMatchObject({ state: "done", message: NOTHING_HEARD });
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);
  });

  it("releases the microphone when the recognizer fails, and keeps the words after stop", () => {
    let { voice, engine, id } = listening();
    engine.report({ id, kind: "error", message: "The audio input stopped." });
    expect(view(voice.state(id))).toMatchObject({ state: "error", text: "", message: "Voice input stopped: The audio input stopped." });
    expect(engine.calls.at(-1)).toBe(`cancel ${id}`);

    ({ voice, engine, id } = listening());                                     // after stop, "no speech" keeps what was heard
    engine.report({ id, kind: "partial", text: "almost" });
    voice.stop(id);
    engine.report({ id, kind: "error", message: "No speech detected" });
    expect(view(voice.state(id))).toMatchObject({ state: "done", text: "almost" });
  });

  it("ends the recording with a message when the engine fails to start", () => {
    let { voice, engine } = made();
    engine.failStart = true;
    expect(view(voice.start("en-US"))).toMatchObject({ state: "error", message: "Voice input couldn't start: no helper" });

    ({ voice, engine } = made());
    const id = view(voice.start("en-US")).id;
    engine.report({ id, kind: "error", message: "the speech recognizer quit unexpectedly." });
    expect(view(voice.state(id))).toMatchObject({ state: "error",
      message: "Voice input couldn't start: the speech recognizer quit unexpectedly." });
  });

  it("keeps the level between 0 and 1, rounded", () => {
    const { voice, engine, id } = listening();
    for (const [sent, shown] of [[2, 1], [-1, 0], [Number.NaN, 0], [0.123456, 0.123]]) {
      engine.report({ id, kind: "level", level: sent });
      expect(view(voice.state(id)).level).toBe(shown);
    }
  });
});

describe("the demo engine", () => {
  it.each(["tr-TR", "en-US"] as const)("hears its %s sentence a word at a time, without a microphone", (locale) => {
    const clock = new ManualClock();
    const voice = new Voice({ engine: new DemoEngine(clock, 0.01), clock });
    const id = view(voice.start(locale)).id;
    clock.advance(0.035);
    const words = DEMO_SENTENCES[locale].split(" ");
    expect(view(voice.state(id))).toMatchObject({ state: "listening", partial: words.slice(0, 3).join(" ") });
    expect(view(voice.state(id)).level).toBeGreaterThanOrEqual(0.25);
    voice.stop(id);
    clock.advance(0.01);
    expect(view(voice.state(id))).toMatchObject({ state: "done", text: words.slice(0, 3).join(" ") });
  });

  it("says nothing more once cancelled", () => {
    const clock = new ManualClock();
    const voice = new Voice({ engine: new DemoEngine(clock, 0.01), clock });
    const id = view(voice.start("en-US")).id;
    clock.advance(0.02);
    voice.cancel(id);
    clock.advance(1);
    expect(view(voice.state(id))).toMatchObject({ state: "cancelled", partial: "", text: "" });
  });
});

describe("voice options", () => {
  it("lists the languages and modes Settings offers, and checks them", () => {
    expect(voiceOptions()).toEqual({ locales: [{ id: "en-US", label: "English" }, { id: "tr-TR", label: "Turkish" }],
      modes: ["toggle", "push"] });
    expect([isVoiceLocale("tr-TR"), isVoiceLocale("hasOwnProperty"), isVoiceLocale(1)]).toEqual([true, false, false]);
    expect([isVoiceMode("push"), isVoiceMode("hold"), isVoiceMode(undefined)]).toEqual([true, false, false]);
  });

  it("starts in the saved language when none is asked for", () => {
    expect(pickLocale("", "tr-TR")).toBe("tr-TR");
    expect(pickLocale(undefined, "xx")).toBe("en-US");
    expect(pickLocale("de-DE", "tr-TR")).toBe("de-DE");                       // still refused when it starts
  });

  it("gives macOS the same reasons for its prompts from the voice helper as from the app", () => {
    const plist = readFileSync(fileURLToPath(new URL("../../../native/voice/Info.plist", import.meta.url)), "utf8");
    const builder = readFileSync(fileURLToPath(new URL("../../../electron-builder.yml", import.meta.url)), "utf8");
    for (const key of ["NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription"]) {
      const app = new RegExp(`${key}: "([^"]+)"`).exec(builder)?.[1];
      expect(app).toBeTruthy();
      expect(plist).toContain(`<key>${key}</key>\n\t<string>${app}</string>`);
    }
  });
});
