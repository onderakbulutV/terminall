// What a workspace's + menu starts besides its chats and terminals (NewItems.tsx): a new agent that works in it.
import type { Workspace } from "@shared/workspaces";
import { freshDraft } from "../sheets/agent/agentDraft";
import { useAgents } from "../sheets/agent/agentsStore";
import { openAgents } from "../sheets/agent/openAgent";

/** Opens the New agent form with the workspace's folder as its project. */
export function createAgentIn(w: Workspace): void {
  const agents = useAgents.getState();
  const draft = agents.draft ?? freshDraft(undefined);
  agents.freshDraft({ ...draft, project: w.folders[0], projectTouched: true });
  agents.set({ selected: "new" });
  openAgents();
}
