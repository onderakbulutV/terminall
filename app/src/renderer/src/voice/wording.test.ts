// What voice input says: the microphone, the screen reader, where the words went, and the kept offer.
import { expect, test } from "vitest";
import type { VoiceSnapshot } from "./controller";
import { insertText } from "./insertText";
import type { VoiceField, VoiceTarget } from "./target";
import { announcement, insertedNotice, micView, offerView, stillListed } from "./wording";

const field = (): VoiceField => ({ element: () => null, insert: () => {} });
const snap = (extra: Partial<VoiceSnapshot<VoiceTarget>> = {}): VoiceSnapshot<VoiceTarget> => ({ phase: "ready", level: 0, partial: "",
  message: "", locale: "en-US", mode: "toggle", held: false, target: null, recording: null, ...extra });

test("a field's microphone is pressed only while its own field is being dictated into", () => {
  const mine = field(), other = field();
  const target: VoiceTarget = { kind: "message", key: "a", node: mine, name: "acme-api" };
  expect(micView(snap(), mine, "English")).toEqual({ pressed: false, state: "ready", label: "Dictate in English",
    title: "Dictate in English (or ⌃⇧V) · the language is in Settings › Voice" });
  expect(micView(snap({ mode: "push" }), mine, "English").title).toBe("Dictate in English (or hold ⌃⇧V) · the language is in Settings › Voice");
  const listening = snap({ phase: "listening", target });
  expect(micView(listening, mine, "Turkish")).toEqual({ pressed: true, state: "listening", label: "Stop dictating",
    title: "Listening in Turkish · click or ⌃⇧V to stop · Esc: cancel" });
  expect(micView(listening, other, "Turkish").pressed).toBe(false);
  expect(micView(snap({ phase: "listening", target, mode: "push", held: true }), mine, "English").title)
    .toBe("Listening in English · let go of ⌃⇧V to stop · Esc: cancel");
  expect(micView(snap({ phase: "transcribing", target }), mine, "English").title).toBe("Finishing the last words · Esc: cancel");
});

test("the screen reader hears the phases and the problems, never every word", () => {
  expect(announcement({ phase: "starting", message: "" }, "English")).toBe("Starting to listen in English");
  expect(announcement({ phase: "listening", message: "" }, "Turkish")).toBe("Listening in Turkish");
  expect(announcement({ phase: "transcribing", message: "" }, "English")).toBe("Finishing");
  expect(announcement({ phase: "denied", message: "Not allowed." }, "English")).toBe("Not allowed.");
  expect(announcement({ phase: "ready", message: "Nothing was heard." }, "English")).toBe("Nothing was heard.");
  expect(announcement({ phase: "ready", message: "" }, "English")).toBeNull();
});

test("words put in a field out of sight say where they are", () => {
  const m: VoiceTarget = { kind: "message", key: "a", node: field(), name: "acme-api" };
  const own: VoiceTarget = { kind: "field", key: "m1", node: field(), name: "Fix the tests" };
  expect(insertedNotice(m, true)).toBe("");
  expect(insertedNotice(m, false)).toBe("The dictated words are in Write to session.");
  expect(insertedNotice(own, false)).toBe("The dictated words are in Fix the tests.");
});

test("kept words say why, and go back only to the row they were dictated for", () => {
  const m: VoiceTarget = { kind: "message", key: "a", node: field(), name: "acme-api" };
  expect(offerView(m, true)).toEqual({ title: "Dictated text kept",
    about: "You dictated this for acme-api, but another row is selected now, so nothing was put in the field.",
    insert: "Insert into the draft for acme-api" });
  expect(offerView(m, false).insert).toBeNull();
  expect(offerView(m, false).about).toMatch(/for acme-api, which isn't listed now/);
  expect(offerView({ ...m, key: null }, false).about).toMatch(/for no row, which isn't listed now/);
  expect(offerView({ kind: "field", key: "m1", node: field(), name: "Fix the tests" }, false))
    .toEqual({ title: "Dictated text kept", about: "You dictated this into Fix the tests, which has closed. Select the words to copy them.", insert: null });
  expect(stillListed(m, [{ sid: "b" }, { sid: "a" }])).toBe(true);
  expect(stillListed(m, [{ sid: "b" }])).toBe(false);
  expect(stillListed({ ...m, key: null }, [{ sid: "a" }])).toBe(false);
});

test("dictated words go in at the cursor with spaces only where they are missing", () => {
  expect(insertText("", 0, 0, "api")).toEqual({ value: "api ", cursor: 4 });
  expect(insertText("In fix it", 3, 3, "api")).toEqual({ value: "In api fix it", cursor: 7 });
  expect(insertText("Inapi", 2, 2, "docs")).toEqual({ value: "In docs api", cursor: 8 });
  expect(insertText("Fix the bug in .", 15, 15, "api")).toEqual({ value: "Fix the bug in api.", cursor: 18 });
  expect(insertText("replace OLD here", 8, 11, "api")).toEqual({ value: "replace api here", cursor: 11 });
});
