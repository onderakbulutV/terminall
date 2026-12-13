// What the command field says, as in the Python window: its button, its note and its placeholder, which change
// while a /close waits for its confirmation. DOM-free, so it is tested in node.
import type { PendingCloseView } from "@shared/commandBar";

export interface CommandFieldText {
  action: string;
  note: string;
  placeholder: string;
}

const HINT = "Command (/) · Tab: complete · /help lists them";

/** `selected`: the row selected now. A /close is confirmed only on its own row. */
export function commandFieldText(pending: PendingCloseView | null, selected: string | null): CommandFieldText {
  if (!pending) return { action: "Run", note: "", placeholder: HINT };
  const own = pending.key === selected;
  return {
    action: own ? "Confirm close" : "Run",
    note: own ? `Close ${pending.name}? Confirm, or Esc to cancel.`
      : `A /close waits for ${pending.name} — select that row to confirm it, or Esc to cancel.`,
    placeholder: `■ Close ${pending.name}? Enter on an empty field: confirm · Esc: cancel`,
  };
}
