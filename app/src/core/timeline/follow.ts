// A session followed as a chat beside its terminal: its own messages and answers, and the tools it used between
// them, in order, from its transcript. Data only: the window shows the text as text (the answers as Markdown).
import type { Followed, FollowItem } from "@shared/queries";
import type { Session } from "../claude/session";

/** The most steps shown (the newest). */
export const FOLLOW_SHOWN = 150;

export function followed(s: Session, now: number, shown = FOLLOW_SHOWN): Followed {
  const working = s.activity(now).status === "working";
  const main = s.main;
  const steps: { ts: number; order: number; item: FollowItem }[] = [];
  (main?.turns ?? []).forEach((t, i) => {
    steps.push({ ts: t.ts, order: steps.length, item: { kind: t.role === "user" ? "you" : "reply", id: `turn-${i}-${t.ts}`, text: t.text } });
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
  return { working, items: steps.slice(-shown).map((s) => s.item) };
}
