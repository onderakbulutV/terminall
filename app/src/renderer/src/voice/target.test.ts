// Which field a recording writes into, and whether its words may still go there.
import { expect, test } from "vitest";
import { placement, pinTarget, type VoiceField } from "./target";

const field = (own?: { name: string; key: string | null }, gone = false): VoiceField =>
  ({ element: () => null, insert: () => {}, ...(own ? { own: () => own, gone: () => gone } : {}) });

test("the field is pinned when the recording starts", () => {
  const message = field();
  const now = { selected: "row-a", selectedName: "acme-api", message };
  expect(pinTarget(message, now)).toEqual({ kind: "message", key: "row-a", node: message, name: "acme-api" });
  expect(pinTarget(null, now)).toEqual({ kind: "message", key: "row-a", node: message, name: "acme-api" });   // ⌃⇧V elsewhere
  expect(pinTarget(null, { ...now, selected: null, selectedName: "" }))
    .toEqual({ kind: "message", key: null, node: message, name: "the selected row" });
  // a field that names itself, such as one agent's message field: it is its own target, for that agent
  const own = field({ name: "Fix the tests", key: "m1" });
  expect(pinTarget(own, now)).toEqual({ kind: "field", key: "m1", node: own, name: "Fix the tests" });
});

test("the words go in only where they were dictated for, never into another session", () => {
  const message = field();
  const m = { kind: "message" as const, key: "row-a", node: message, name: "acme-api" };
  expect(placement(m, { selected: "row-a" })).toBe("insert");
  expect(placement(m, { selected: "row-c" })).toBe("offer");                      // the field writes to another row now
  expect(placement(m, { selected: null })).toBe("offer");
  expect(placement({ ...m, key: null }, { selected: null })).toBe("insert");
  expect(placement(null, { selected: "row-a" })).toBe("offer");
  const own = { kind: "field" as const, key: "m1", node: field({ name: "Fix the tests", key: "m1" }), name: "Fix the tests" };
  expect(placement(own, { selected: "row-c" })).toBe("insert");                   // it only writes to its own, shown or not
  const gone = { ...own, node: field({ name: "Fix the tests", key: "m1" }, true) };
  expect(placement(gone, { selected: "row-a" })).toBe("offer");                   // removed: offered back
});
