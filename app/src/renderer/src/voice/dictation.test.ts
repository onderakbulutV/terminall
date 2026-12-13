// What the dictation bar and a problem show, and where they sit.
import { expect, test } from "vitest";
import { barWords, clampLevel, dictationView, wordsTail } from "./dictationView";
import { BAR_INSET, barPlacement, EDGE, problemPlacement } from "./layout";
import { START_FAILED } from "./phases";

test("the bar shows in the field while a recording runs, a problem shows above it, and nothing otherwise", () => {
  for (const phase of ["starting", "listening", "transcribing"]) {
    const v = dictationView({ phase });
    expect([v.bar, v.problem, v.state], phase).toEqual([true, false, phase]);
  }
  for (const phase of ["error", "denied", "unavailable"]) {
    const v = dictationView({ phase, message: "x" });
    expect([v.bar, v.problem, v.state], phase).toEqual([false, true, phase]);
  }
  for (const phase of ["ready", undefined]) {
    expect(dictationView({ phase, message: "Nothing was heard." })).toEqual({ bar: false, problem: false, state: "hidden", level: 0,
      partial: "", message: "", done: false, actions: [] });
  }
  expect(dictationView(null).bar).toBe(false);
  expect(dictationView({ phase: "listening" }).done).toBe(true);                 // Done while it still listens
  expect(dictationView({ phase: "transcribing" }).done).toBe(false);             // the last words are being finished
});

test("the level is clamped, and moves the bars only while listening", () => {
  expect([-1, 0, 0.42, 1, 7, NaN, "0.5", null, undefined].map(clampLevel)).toEqual([0, 0, 0.42, 1, 1, 0, 0.5, 0, 0]);
  expect(dictationView({ phase: "listening", level: 3 }).level).toBe(1);
  expect(dictationView({ phase: "transcribing", level: 0.8 }).level).toBe(0);
  expect(dictationView({ phase: "starting", level: 0.8 }).level).toBe(0);
});

test("the words heard so far show while listening and transcribing, the newest ones when they are long", () => {
  expect(dictationView({ phase: "listening", partial: "fix the" }).partial).toBe("fix the");
  expect(dictationView({ phase: "transcribing", partial: "fix the build" }).partial).toBe("fix the build");
  expect(dictationView({ phase: "starting", partial: "old" }).partial).toBe("");
  expect(dictationView({ phase: "error", partial: "old", message: "x" }).partial).toBe("");
  expect(wordsTail("add a retry")).toBe("add a retry");
  const long = "Boş klasör durumu için bir test ekle ve bütün testleri çalıştır, sonra sonucu bana yaz";
  const tail = wordsTail(long, 32);
  expect(tail.startsWith("…") && tail.length <= 32 && long.endsWith(tail.slice(1))).toBe(true);
  expect(!tail.slice(1).startsWith(" ") && long.includes(" " + tail.slice(1))).toBe(true);   // cut at a word
  expect(wordsTail("  two   spaces ")).toBe("two spaces");
});

test("with no words yet, the bar says what is happening", () => {
  expect(barWords(dictationView({ phase: "starting" }), "English")).toBe("Starting…");
  expect(barWords(dictationView({ phase: "listening" }), "Turkish")).toBe("Listening in Turkish…");
  expect(barWords(dictationView({ phase: "transcribing" }), "English")).toBe("Finishing…");
  expect(barWords(dictationView({ phase: "listening", partial: "fix it" }), "English")).toBe("fix it");
});

test("a problem keeps the main process's own words and offers Try again and Close", () => {
  const denied = dictationView({ phase: "denied", message: "Allow terminALL under Privacy & Security › Speech Recognition." });
  expect(denied.message).toBe("Allow terminALL under Privacy & Security › Speech Recognition.");
  expect(denied.actions).toEqual(["retry", "dismiss"]);
  expect(dictationView({ phase: "error" }).message).toBe(START_FAILED);         // no words from the main process: ours
  expect(dictationView({ phase: "listening" }).actions).toEqual([]);
});

test("the bar sits inside the field at its right end: centred in one line, at the bottom of a taller field", () => {
  const view = { width: 1440, height: 900, top: 40 };
  const bar = { width: 260, height: 30 };
  const line = { left: 20, right: 1160, top: 855, bottom: 885 };             // the message field: one line
  const one = barPlacement(line, view, bar);
  expect(one.where).toBe("inside");
  expect(one.left + bar.width).toBe(line.right - BAR_INSET);                // at its right end
  expect(one.top).toBe(line.top);                                           // centred: same height as the field
  expect(one.room).toBe(bar.width + 2 * BAR_INSET);                         // the text keeps clear of it
  const area = { left: 200, right: 1200, top: 600, bottom: 720 };           // a field of several lines
  const tall = barPlacement(area, view, bar);
  expect(tall.top + bar.height).toBe(area.bottom - BAR_INSET);              // at the bottom, where the cursor goes
  const narrow = barPlacement({ left: 100, right: 300, top: 0, bottom: 30 }, view, bar);
  expect(narrow.left).toBe(100 + BAR_INSET);                                // never outside the field's left edge
  const none = barPlacement(null, view, bar);                               // no field shown: bottom centre
  expect([none.where, none.left, none.top + bar.height]).toEqual(["free", (1440 - 260) / 2, 900 - EDGE]);
});

test("a problem shows just above its field, or below when there is no room above", () => {
  const view = { width: 1440, height: 900, top: 40 };
  const box = { width: 360, height: 110 };
  const field = { left: 20, right: 1160, top: 855, bottom: 885 };
  const above = problemPlacement(field, view, box);
  expect(above.where).toBe("above");
  expect(above.top + box.height).toBeLessThanOrEqual(field.top);
  expect(above.left + box.width).toBe(field.right);                         // its right edge with the field's
  const high = problemPlacement({ ...field, top: 60, bottom: 90 }, view, box);
  expect(high.where).toBe("below");
  expect(high.top).toBeGreaterThanOrEqual(90);
  const edge = problemPlacement({ left: 0, right: 100, top: 500, bottom: 530 }, view, box);
  expect(edge.left).toBe(EDGE);                                             // inside the window
});
