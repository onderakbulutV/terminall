import { describe, expect, it } from "vitest";
import { stagedNotice, stagedProblem, stageFor } from "./staging";

/** A promise settled from the test, to change the selection while a check is on its way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("Library text in the message field", () => {
  it("is bound to the row it was checked for, not the one selected when the check came back", async () => {
    const view = { selected: "A" as string | null };
    const reply = deferred<{ text: string; target: string }>();
    const asked: (string | null)[] = [];
    const staging = stageFor(view.selected, (key) => { asked.push(key); return reply.promise; });
    view.selected = "B";                                     // selected before the library's check came back
    reply.resolve({ text: "run the tests", target: "api-refactor" });
    const r = await staging;
    expect(asked).toEqual(["A"]);
    expect(r).toEqual({ key: "A", text: "run the tests", target: "api-refactor" });
    if ("error" in r) throw new Error("staged");
    expect(stagedProblem(r, "run the tests", view.selected)).toMatch(/prepared for api-refactor/);   // not sent to B
    expect(stagedProblem(r, "run the tests", "A")).toBe("");
    expect(stagedProblem(r, "run the tests, then lint", "B")).toBe("");          // changed by hand: the user's own
    expect(stagedProblem(null, "anything", "B")).toBe("");
    expect(await stageFor("A", async () => ({ error: "No such entry" }))).toEqual({ error: "No such entry" });
  });

  it("says where it went, when the selection moved and when it replaced a draft", () => {
    const staged = { key: "A", text: "run", target: "api" };
    expect(stagedNotice(staged, "A", "")).toEqual({ message: "In the message field for api — Enter, then Enter again, sends it",
      severity: "information", seconds: 5 });
    expect(stagedNotice(staged, "A", "old draft")).toMatchObject({ message: expect.stringContaining("(it replaced the text that was there)"), severity: "warning" });
    expect(stagedNotice(staged, "A", "run").severity).toBe("information");
    expect(stagedNotice(staged, "B", "")).toMatchObject({ message: expect.stringContaining("another row is selected now"), seconds: 7 });
  });
});
