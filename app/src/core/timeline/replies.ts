// A session's latest messages, for the replies view and the details panel. Data only: the page shows the
// text as text, never as HTML.
import { ago, oneLine } from "@shared/format";
import type { Replies } from "@shared/queries";
import type { Session } from "../claude/session";
import { AGENT_LABEL } from "./entry";
import { hm } from "./localTime";

export const REPLIES_SHOWN = 12;   // messages in a session's replies view

export type { Replies, ReplyTurn } from "@shared/queries";

/** The session's last messages, oldest first. `terminal`: the app's terminal it runs in (null: elsewhere). */
export function replies(s: Session, now: number, terminal: string | null = null, shown = REPLIES_SHOWN): Replies {
  const turns = (s.main?.turns ?? []).slice(-shown);
  const agent = AGENT_LABEL[s.agent] ?? s.agent;
  return {
    title: `Replies · ${s.name}`,
    agent,
    sub: `last ${turns.length} messages · live`,
    working: s.activity(now).status === "working",
    turns: turns.map((t) => ({ role: t.role === "user" ? "you" : "claude", time: hm(t.ts), text: t.text })),
    target: { sid: s.sid, name: s.name, provider: agent, tty: s.live ? s.tty : "", live: s.live,
      terminal: s.live ? terminal : null },
  };
}

export interface PromptAndReply {
  lastPrompt: string;                                         // "" when there is none
  lastReply: { ts: number; ago: string; text: string } | null;
}

/** The last prompt and the last reply, each on one line, for the session's details. */
export function promptAndReply(s: Session, now: number): PromptAndReply {
  const turns = s.main?.turns ?? [];
  const reply = turns.findLast((t) => t.role === "assistant");
  return {
    lastPrompt: s.main?.lastPrompt ? oneLine(s.main.lastPrompt, 400) : "",
    lastReply: reply ? { ts: reply.ts, ago: ago(reply.ts, now), text: oneLine(reply.text, 600) } : null,
  };
}
