import { describe, expect, it } from "vitest";
import { VIEW_KEYS, viewKey, type KeyLike } from "./viewShortcuts";

const key = (k: string, more: Partial<KeyLike> = {}): KeyLike =>
  ({ key: k, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false, ...more });
const free = { typing: false, busy: false };

describe("the views' one-letter keys", () => {
  it("open a view from the dashboard", () => {
    expect(viewKey(key("l"), free)).toBe(VIEW_KEYS.l);
    expect(viewKey(key("q"), free)).toBe(VIEW_KEYS.q);
    for (const k of ["n", "c", "f", "t"]) expect(viewKey(key(k), free)).toBe(VIEW_KEYS[k]);
    expect(viewKey(key("x"), free)).toBeNull();
    expect(viewKey(key("toString"), free)).toBeNull();
  });

  it("leave typing, other shortcuts, the palette and open views alone", () => {
    expect(viewKey(key("d"), { typing: true, busy: false })).toBeNull();
    expect(viewKey(key("d"), { typing: false, busy: true })).toBeNull();
    expect(viewKey(key("d", { metaKey: true }), free)).toBeNull();
    expect(viewKey(key("d", { defaultPrevented: true }), free)).toBeNull();
    expect(viewKey(key("d", { isComposing: true }), free)).toBeNull();
  });
});
