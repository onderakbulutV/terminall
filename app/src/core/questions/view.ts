// The question as the window shows it, and picking the parser for a session's agent.
import { parseQuestion } from "./parse";
import { AGENT_LABEL, fingerprint, rowTitle, takesText, type Question } from "./question";

/** Reads a Codex screen into a Question (Codex's own parser; not part of this module). */
export type ScreenParser = (screen: string) => Question | null;

/** The question on a session's screen, read with its agent's parser. Without a Codex parser a Codex
 *  screen has no question. */
export function parseFor(agent: string, screen: string, codex?: ScreenParser): Question | null {
  if (agent === "codex") return codex ? codex(screen) : null;
  return parseQuestion(screen);
}

export interface QuestionRowView {
  title: string;
  detail: string;
  text: boolean;        // the row takes text
  available: boolean;   // terminALL can pick it
  note: string;         // why it can't
}

export interface QuestionView {
  title: string;
  agent: string;
  kind: string;
  context: string[];
  rows: QuestionRowView[];
  cursor: number;
  fingerprint: string;  // the page answers by fingerprint, so an answer can't land on a question that replaced it
}

/** The question for the window's answer view. */
export function questionView(session: { name: string; agent: string }, q: Question): QuestionView {
  return {
    title: `${AGENT_LABEL[session.agent] ?? session.agent} is asking · ${session.name}`,
    agent: session.agent,
    kind: q.kind,
    context: q.context,
    rows: q.rows.map((r) => ({ title: rowTitle(r), detail: r.detail.join(" "), text: takesText(r),
      available: !r.unavailable, note: r.unavailable })),
    cursor: q.cursor,
    fingerprint: fingerprint(q),
  };
}
