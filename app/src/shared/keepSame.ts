// A state that arrives over IPC is a new copy each time, even where nothing changed. keepSame gives back the earlier
// copy wherever the new one holds the same values, so React (and its compiler's memo) sees what didn't change as
// unchanged, and only what changed is drawn again. Plain data only: objects, arrays and primitives.

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/** `next`, with every part deep-equal to the same part of `prev` replaced by `prev`'s (all of `prev` when equal). */
export function keepSame<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return prev as T;
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length;
    const out = next.map((item, i) => {
      const kept = keepSame(prev[i], item);
      if (kept !== prev[i]) same = false;
      return kept;
    });
    return (same ? prev : out) as T;
  }
  if (isPlain(prev) && isPlain(next)) {
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      const kept = Object.hasOwn(prev, key) ? keepSame(prev[key], next[key]) : next[key];
      if (kept !== prev[key] || !Object.hasOwn(prev, key)) same = false;
      out[key] = kept;
    }
    return (same ? prev : out) as T;
  }
  return next;
}
