import { describe, expect, it } from "vitest";
import { armedText, moveChoice, pickAnswer, unavailableText } from "./answerLogic";

describe("picking an answer", () => {
  it("takes two picks of the same choice, and never arms an unpickable choice", () => {
    const pick = { row: 1, text: "", fingerprint: "f1", available: true };
    const first = pickAnswer({ armed: null, sending: null }, pick);
    expect(first.action).toBe("arm");
    expect(pickAnswer({ armed: first.armed, sending: null }, pick).action).toBe("send");
    expect(pickAnswer({ armed: first.armed, sending: null }, { ...pick, row: 2 }).action).toBe("arm");          // another row
    expect(pickAnswer({ armed: first.armed, sending: null }, { ...pick, fingerprint: "f2" }).action).toBe("arm"); // new question
    expect(pickAnswer({ armed: first.armed, sending: null }, { ...pick, text: "x" }).action).toBe("arm");        // other text
    expect(pickAnswer({ armed: first.armed, sending: null }, { ...pick, available: false })).toEqual({ action: "unavailable", armed: null });
  });

  it("sends nothing again while an answer to the same question is on its way", () => {
    const pick = { row: 1, text: "", fingerprint: "f1", available: true };
    const armed = { row: 1, text: "", fingerprint: "f1" };
    expect(pickAnswer({ armed, sending: "f1" }, pick)).toEqual({ action: "sending", armed: null });
    expect(pickAnswer({ armed, sending: "f0" }, pick).action).toBe("send");     // a reply to an older question
  });

  it("words the line under the choices, and keeps the highlight on a choice", () => {
    const row = { title: "2. Yes, and don't ask again", detail: "", text: false, available: false, note: "it isn't on screen" };
    expect(unavailableText(row)).toBe("“2. Yes, and don't ask again” can't be picked from terminALL: it isn't on screen. /focus opens its window.");
    expect(armedText(row)).toBe("Enter again (or click) to answer “2. Yes, and don't ask again”");
    expect([moveChoice(0, -1, 3), moveChoice(1, 1, 3), moveChoice(2, 1, 3)]).toEqual([0, 2, 2]);
  });
});
