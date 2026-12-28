// Whether what an agent said on an error channel means its plan is used up: by its code first, else by its words.

/** How Claude Code and Codex say it ("You've hit your session limit", "You've hit your usage limit.", …). */
const WORDS = /\b(?:hit|reached) your\b[^.\n]*\blimit|\busage limit\b[^.\n]*\breached|\b(?:usage|session|weekly|5-hour|opus|sonnet) limit reached|\bout of (?:extra )?usage\b/i;

export const saysLimit = (text: string): boolean => WORDS.test(text);

/** Only ever given an error (an SDK message, a turn's error, stderr), never a reply or a tool's output. Something the
 *  agent will retry is not one. */
export function limitReached(error: unknown): boolean {
  if (typeof error === "string") return saysLimit(error);
  if (typeof error !== "object" || error === null) return false;
  const e = error as Record<string, unknown>;
  if (e.willRetry === true) return false;
  if (e.error === "rate_limit") return true;                                  // Claude Code's failed message
  const info = e.codexErrorInfo;
  if (info === "usageLimitExceeded" || (typeof info === "object" && info !== null && "usageLimitExceeded" in info)) return true;
  return typeof e.message === "string" && saysLimit(e.message);
}
