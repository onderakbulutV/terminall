// What a workspace's + menu starts: a Claude Code or Codex session in its folder, as a tab listed under it, or a
// new agent that works in it.
import type { Workspace } from "@shared/workspaces";
import { freshDraft } from "../sheets/agent/agentDraft";
import { useAgents } from "../sheets/agent/agentsStore";
import { openAgent } from "../sheets/agent/openAgent";
import { launchIn } from "../terminal/launch";
import { terminals } from "../terminal/sessions";
import { startChat } from "../store/chats";

/** Starts Claude Code or Codex in the workspace's folder, in a new tab under it. */
export function openSessionIn(w: Workspace, agent: "claude" | "codex"): void {
  terminals.open({ launch: launchIn(w.folders[0], agent), name: `${agent === "codex" ? "Codex" : "Claude Code"} · ${w.name}`, workspace: w.id });
}

/** Starts a chat with Claude or Codex in the workspace's folder, in a tab under it. */
export function openChatIn(w: Workspace, agent: "claude" | "codex"): void {
  void startChat(agent, w.folders[0], w.id);
}

/** Opens the New agent form with the workspace's folder as its project. */
export function createAgentIn(w: Workspace): void {
  const agents = useAgents.getState();
  const draft = agents.draft ?? freshDraft(undefined);
  agents.freshDraft({ ...draft, project: w.folders[0], projectTouched: true });
  agents.set({ selected: "new" });
  openAgent("agents");
}
