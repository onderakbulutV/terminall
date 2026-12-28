// A chat's name in its tab and in the sidebar: what you first asked in it, else the agent and the folder.
import { agentShort } from "@shared/agents";
import type { ChatState } from "@shared/chat";
import { folderName } from "@shared/workspaces";

const MAX = 48;

export function chatTitle(chat: Pick<ChatState, "agent" | "cwd" | "items">): string {
  const first = chat.items.find((i) => i.kind === "you");
  const line = first && "text" in first ? first.text.split("\n").find((l) => l.trim())?.trim().replace(/\s+/g, " ") ?? "" : "";
  if (!line) return `${agentShort(chat.agent)} · ${folderName(chat.cwd)}`;
  return line.length > MAX ? `${line.slice(0, MAX - 1).trimEnd()}…` : line;
}
