// A session followed as a chat beside its terminal: its own messages and answers, the tools it used and the times it
// thought between them, in order, from its transcript, and what it is doing now. Data only: the window shows the
// text as text (the answers as Markdown).
import type { Followed, FollowItem } from "@shared/queries";
import type { Session } from "../claude/session";

/** The most steps shown (the newest). */
export const FOLLOW_SHOWN = 150;

/** How long after your message a session with no answer yet still counts as working on it. */
const ANSWER_WINDOW = 15 * 60;

export function followed(s: Session, now: number, shown = FOLLOW_SHOWN): Followed {
  const activity = s.activity(now);
  const main = s.main;
  // the transcript shows a request with no answer yet before the session's own status says it is busy
  const lastTurn = main?.turns.at(-1);
  const answering = Boolean(s.live && lastTurn?.role === "user" && now - lastTurn.ts < ANSWER_WINDOW && (main?.lastInterrupt ?? 0) < lastTurn.ts);
  const state = activity.status === "input?" && s.live ? "waiting" : activity.status === "working" || answering ? "working" : "idle";
  const doing = state === "idle" ? "" : activity.status === "working" || state === "waiting" ? activity.doing : "thinking…";
  const working = state === "working";

  const steps: { ts: number; order: number; item: FollowItem }[] = [];
  (main?.turns ?? []).forEach((t, i) => {
    steps.push({ ts: t.ts, order: steps.length, item: { kind: t.role === "user" ? "you" : "reply", id: `turn-${i}-${t.ts}`, text: t.text } });
  });
  (main?.thoughts ?? []).forEach((t, i) => {
    if (t.seconds >= 1) steps.push({ ts: t.ts, order: steps.length, item: { kind: "thought", id: `thought-${i}-${t.ts}`, seconds: t.seconds } });
  });
  // Codex lists a call only once it returns: the ones still out are among the pending ones
  const events = main ? [...main.events, ...[...main.pending.values()].filter((p) => !main.events.includes(p))] : [];
  events.filter((e) => e.kind === "tool" && !e.agent).forEach((e, i) => {
    // a tool with no result while the session works is running; one left without a result was stopped
    const status = e.error ? "error" : e.done || !working ? "done" : "running";
    steps.push({ ts: e.ts, order: steps.length, item: { kind: "tool", id: `tool-${i}-${e.ts}`, tool: e.tool, summary: e.text, status,
      output: e.output || e.detail } });
  });
  steps.sort((a, b) => a.ts - b.ts || a.order - b.order);
  return { now: state, doing, items: steps.slice(-shown).map((s) => s.item) };
}
