// What closing a tab asks first: only a terminal with a Claude Code or Codex session still running in it, since
// closing ends that session there. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import type { ConfirmRequest } from "../dialogs/confirm";

export function closeQuestion(tab: { id: string; kind: string }, rows: SessionRow[]): ConfirmRequest | null {
  if (tab.kind !== "terminal") return null;
  const row = rows.find((r) => r.live && r.terminal === tab.id);
  if (!row) return null;
  const agent = row.agent === "codex" ? "Codex" : "Claude Code";
  return {
    title: `Close ${row.name}?`,
    body: `${agent} stops in this terminal. Its history is kept, so you can continue it later.`,
    confirm: "Close",
    danger: true,
  };
}
