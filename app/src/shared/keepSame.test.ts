import { describe, expect, it } from "vitest";
import { keepSame } from "./keepSame";

describe("keeping what didn't change", () => {
  it("gives back the earlier copy when nothing changed, however deep", () => {
    const prev = { rows: [{ id: 1, tags: ["a"] }, { id: 2, tags: [] }], now: 5 };
    expect(keepSame(prev, structuredClone(prev))).toBe(prev);
  });

  it("keeps the unchanged parts and takes the changed ones", () => {
    const prev = { rows: [{ id: 1, name: "a" }, { id: 2, name: "b" }], now: 5 };
    const next = keepSame(prev, { rows: [{ id: 1, name: "a" }, { id: 2, name: "B" }], now: 6 });
    expect(next).not.toBe(prev);
    expect(next.rows[0]).toBe(prev.rows[0]);
    expect(next.rows[1]).toEqual({ id: 2, name: "B" });
    expect(next.now).toBe(6);
  });

  it("sees added, removed and reordered items and keys", () => {
    const prev = { list: [1, 2], a: 1 } as Record<string, unknown>;
    expect(keepSame(prev, { list: [1, 2, 3], a: 1 })).not.toBe(prev);
    expect(keepSame(prev, { list: [2, 1], a: 1 })).not.toBe(prev);
    expect(keepSame(prev, { list: [1, 2] })).not.toBe(prev);
    expect(keepSame(prev, { list: [1, 2], a: 1, b: undefined })).not.toBe(prev);
    expect(keepSame(null, { a: 1 })).toEqual({ a: 1 });
    expect(keepSame({ a: 1 }, null)).toBeNull();
  });
});
