// What a workspace's + menu starts besides its chats and terminals (NewItems.tsx): a new agent that works in it.
import { freshDraft } from "../sheets/agent/agentDraft";
import { useAgents } from "../sheets/agent/agentsStore";
import { openAgents } from "../sheets/agent/openAgent";

/** Opens the New agent form, with `folder` as its project when there is one. */
export function createAgentIn(folder?: string): void {
  const agents = useAgents.getState();
  const draft = agents.draft ?? freshDraft(undefined);
  agents.freshDraft(folder ? { ...draft, project: folder, projectTouched: true } : draft);
  agents.set({ selected: "new" });
  openAgents();
}
