// The desktop composers' rules, without the page: how tall a growing field gets, what its counter says,
// which keys submit, and how one submission at a time is let through. Tested by tests/js/composer.test.mjs.

export const GROW_CAP = 240;          // px: a composer grows with its text up to this, then scrolls inside

/** The height a growing textarea takes for its content, and whether it scrolls inside. */
export function fitHeight(scrollHeight, cap = GROW_CAP) {
  return { height: Math.min(scrollHeight, cap), scroll: scrollHeight > cap };
}

/** The counter under a request: "n / max", and whether it is over. */
export function counter(text, max) {
  const n = String(text || "").trim().length;
  return { text: `${n.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}`, over: n > max };
}

/** Why a request can't be drafted as it is ("" when it can). */
export function requestProblem(text, max) {
  const t = String(text || "").trim();
  if (!t) return "Write a request first";
  if (t.length > max) {
    return `The request is ${t.length.toLocaleString("en-US")} characters; the limit is ${max.toLocaleString("en-US")}. `
      + "Shorten it, or split it into two requests.";
  }
  return "";
}

/** ⌘Enter, and not while an input method is composing (its Enter picks a candidate). */
export const isSubmitKey = (e) => Boolean(e.metaKey && e.key === "Enter" && !e.isComposing && e.keyCode !== 229);

/** fn, let through once at a time: a call while one is still on its way returns null and does nothing. */
export function oneAtATime(fn) {
  let busy = false;
  const guarded = async (...args) => {
    if (busy) return null;
    busy = true;
    try {
      return await fn(...args);
    } finally {
      busy = false;
    }
  };
  guarded.busy = () => busy;
  return guarded;
}

/** Whether the field may be emptied after a request was drafted: only if it still holds what was sent
 *  (text typed while the drafting ran stays). */
export const clearAfter = (sent, now) => String(now || "").trim() === String(sent || "").trim();
