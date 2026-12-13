import { describe, expect, it } from "vitest";
import type { TagAssignment } from "@shared/tags";
import { flipTag, recount, saveQueue } from "./tagEdits";

const tags = [{ id: "a", name: "a", tone: 0, count: 1 }, { id: "b", name: "b", tone: 1, count: 0 }];

describe("tag edits", () => {
  it("put a tag on or take it off, in the list's order", () => {
    expect(flipTag(["b"], "a", tags)).toEqual(["a", "b"]);
    expect(flipTag(["a", "b"], "a", tags)).toEqual(["b"]);
    expect(recount(tags, "a", -1)[0].count).toBe(0);
    expect(recount(tags, "b", -1)[1].count).toBe(0);
  });

  it("save one row's changes in order, even when an earlier save is slow", async () => {
    const done: string[][] = [];
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const queue = saveQueue(async (ids) => {
      if (!done.length) await slow;
      done.push(ids);
      return { on: ids, error: "" };
    });
    const first = queue(["a"]);
    const second = queue(["a", "b"]);
    release();
    await Promise.all([first, second]);
    expect(done).toEqual([["a"], ["a", "b"]]);
  });

  it("turn a failed save into a message", async () => {
    const queue = saveQueue(() => Promise.reject(new Error("x")) as Promise<TagAssignment>);
    expect((await queue(["a"])).error).toBe("The tags couldn't be saved.");
  });
});
