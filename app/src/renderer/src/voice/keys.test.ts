// ⌃⇧V by its place, in both modes, and Esc while a recording runs.
import { expect, test } from "vitest";
import { isVoiceKey, voiceKey } from "./keys";

const down = (extra = {}) => ({ code: "KeyV", key: "V", ctrlKey: true, shiftKey: true, ...extra });
const up = down;

test("⌃⇧V is the key, by its place, and no other combination", () => {
  expect(isVoiceKey(down())).toBe(true);
  expect(isVoiceKey(down({ key: "\u0016" }))).toBe(true);              // what Control gives the letter varies
  expect(isVoiceKey(down({ shiftKey: false }))).toBe(false);
  expect(isVoiceKey(down({ ctrlKey: false }))).toBe(false);
  expect(isVoiceKey(down({ metaKey: true }))).toBe(false);             // ⌘⇧V stays with macOS
  expect(isVoiceKey(down({ altKey: true }))).toBe(false);
  expect(isVoiceKey(down({ code: "KeyB" }))).toBe(false);
});

test("the key rules: toggle, hold to talk, Esc, repeats and an input method", () => {
  const ready = { mode: "toggle" as const, phase: "ready", held: false };
  expect(voiceKey("keydown", down(), ready)).toEqual({ action: "start", consume: true });
  expect(voiceKey("keydown", down(), { ...ready, phase: "listening" })).toEqual({ action: "stop", consume: true });
  expect(voiceKey("keydown", down(), { ...ready, phase: "starting" })).toEqual({ action: "stop", consume: true });
  expect(voiceKey("keydown", down(), { ...ready, phase: "transcribing" })).toEqual({ action: null, consume: true });
  expect(voiceKey("keydown", down({ repeat: true }), ready)).toEqual({ action: null, consume: true });   // swallowed, not acted on
  expect(voiceKey("keydown", down({ isComposing: true }), ready)).toEqual({ action: null, consume: false });
  expect(voiceKey("keydown", down({ keyCode: 229 }), ready)).toEqual({ action: null, consume: false });
  expect(voiceKey("keydown", { key: "Escape" }, ready)).toEqual({ action: null, consume: false });     // Esc stays the page's
  for (const phase of ["starting", "listening", "transcribing"]) {
    expect(voiceKey("keydown", { key: "Escape" }, { ...ready, phase })).toEqual({ action: "cancel", consume: true });
  }
  expect(voiceKey("keyup", up(), { ...ready, phase: "listening" })).toEqual({ action: null, consume: false });  // toggle: release does nothing

  const held = { mode: "push" as const, phase: "listening", held: true };
  expect(voiceKey("keydown", down(), { ...held, phase: "ready", held: false })).toEqual({ action: "start", consume: true });
  expect(voiceKey("keydown", down({ repeat: true }), held)).toEqual({ action: null, consume: true });
  expect(voiceKey("keyup", up(), held)).toEqual({ action: "stop", consume: true });
  expect(voiceKey("keyup", { key: "Control", code: "ControlLeft", shiftKey: true }, held)).toEqual({ action: "stop", consume: true });
  expect(voiceKey("keyup", { key: "Shift", code: "ShiftRight", ctrlKey: true }, held)).toEqual({ action: "stop", consume: true });
  expect(voiceKey("keyup", { key: "a", code: "KeyA", ctrlKey: true, shiftKey: true }, held)).toEqual({ action: null, consume: false });
  expect(voiceKey("keyup", up({ isComposing: true }), held)).toEqual({ action: null, consume: false });
  // a lost keyup: the next key arrives with a modifier already let go
  expect(voiceKey("keydown", { key: "a", code: "KeyA", ctrlKey: false, shiftKey: true }, held)).toEqual({ action: "stop", consume: false });
  expect(voiceKey("keydown", { key: "A", code: "KeyA", ctrlKey: true, shiftKey: true }, held)).toEqual({ action: null, consume: false });
});
