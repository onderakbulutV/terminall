// What closing a tab asks first: only a terminal with a Claude Code or Codex session still running in it, or a chat
// while its agent works, since closing ends that work. DOM-free, so it is tested in node.
import { agentName } from "@shared/agents";
import type { SessionRow } from "@shared/dashboard";
import type { ConfirmRequest } from "../dialogs/confirm";

export function closeQuestion(tab: { id: string; kind: string }, rows: SessionRow[], chatStatus?: string): ConfirmRequest | null {
  if (tab.kind === "chat") {
    return chatStatus === "working" || chatStatus === "waiting"
      ? { title: "Close this chat?", body: "It stops what it is doing. The chat stays in the sidebar, so you can continue it later.", confirm: "Close", danger: true }
      : null;
  }
  if (tab.kind !== "terminal") return null;
  const row = rows.find((r) => r.live && r.terminal === tab.id);
  if (!row) return null;
  const agent = agentName(row.agent);
  return {
    title: `Close ${row.name}?`,
    body: `${agent} stops in this terminal. Its history is kept, so you can continue it later.`,
    confirm: "Close",
    danger: true,
  };
}
