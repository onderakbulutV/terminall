// The answer view's rules, without the DOM. Picking a choice takes two steps, like sending a message: the first
// Enter (or click) arms it, the second one answers. A choice terminALL can't pick is never armed.
import type { QuestionRowView } from "@shared/questions";

export const ANSWER_HELP = "↑/↓ or 1–9: choose · Enter: pick · Enter again: answer · Esc: close";

/** The choice waiting for its second Enter. */
export interface Armed {
  row: number;
  text: string;
  fingerprint: string;
}

export interface Pick extends Armed {
  available: boolean;
}

export type PickStep = { action: "unavailable" | "sending" | "send"; armed: null } | { action: "arm"; armed: Armed };

/** What a pick does: arm the choice, answer (the same choice picked again), or nothing (unpickable, or an
 *  answer to this question already on its way). */
export function pickAnswer(state: { armed: Armed | null; sending: string | null }, pick: Pick): PickStep {
  if (!pick.available) return { action: "unavailable", armed: null };
  if (state.sending && state.sending === pick.fingerprint) return { action: "sending", armed: null };
  const a = state.armed;
  if (a && a.row === pick.row && a.text === pick.text && a.fingerprint === pick.fingerprint) return { action: "send", armed: null };
  return { action: "arm", armed: { row: pick.row, text: pick.text, fingerprint: pick.fingerprint } };
}

/** Why a choice can't be picked from terminALL. */
export const unavailableText = (row: QuestionRowView) =>
  `“${row.title}” can't be picked from terminALL: ${row.note}. /focus opens its window.`;

/** What the line under the choices says for the armed choice. */
export const armedText = (row: QuestionRowView) => `Enter again (or click) to answer “${row.title}”`;

/** The index `step` rows from `index`, within the choices. */
export const moveChoice = (index: number, step: number, count: number) => Math.max(0, Math.min(count - 1, index + step));
