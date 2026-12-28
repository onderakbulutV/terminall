// The question as the window shows it, and picking the parser for a session's agent.
import { agentShort } from "@shared/agents";
import type { QuestionRowView, QuestionView } from "@shared/questions";
import { parseQuestion } from "./parse";
import { fingerprint, rowTitle, takesText, type Question } from "./question";

/** Reads a Codex screen into a Question (Codex's own parser; not part of this module). */
export type ScreenParser = (screen: string) => Question | null;

/** The question on a session's screen, read with its agent's parser. Without a parser of its
 *  agent a screen has no question. */
export function parseFor(agent: string, screen: string, codex?: ScreenParser): Question | null {
  if (agent === "codex") return codex ? codex(screen) : null;
  return agent === "claude" ? parseQuestion(screen) : null;
}

export type { QuestionRowView, QuestionView };

/** The question for the window's answer view. */
export function questionView(session: { name: string; agent: string }, q: Question): QuestionView {
  return {
    title: `${agentShort(session.agent)} is asking · ${session.name}`,
    agent: session.agent,
    kind: q.kind,
    context: q.context,
    rows: q.rows.map((r) => ({ title: rowTitle(r), detail: r.detail.join(" "), text: takesText(r),
      available: !r.unavailable, note: r.unavailable })),
    cursor: q.cursor,
    fingerprint: fingerprint(q),
  };
}
