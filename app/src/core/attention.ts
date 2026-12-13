// The Needs attention filter's test (the Python viewmodel's needs_attention and attention_count).
import type { Session } from "./claude/session";

/** An open session waiting for an answer, or working but silent long enough to be stuck. */
export function needsAttention(s: Session, now: number): boolean {
  return s.live && (s.activity(now).status === "input?" || s.isStuck(now));
}

/** How many sessions need attention now. */
export function attentionCount(sessions: readonly Session[], now: number): number {
  return sessions.filter((s) => needsAttention(s, now)).length;
}
