// The coding agents that can run on this Mac now, for the menus: asked when the window opens, when one was installed, and
// each time a menu that lists them opens, as you may install one yourself.
import { useEffect } from "react";
import { create } from "zustand";
import { CHAT_AGENTS, type AgentId, type ChatAgent } from "@shared/agents";

const useInstalled = create<{ agents: AgentId[] }>()(() => ({ agents: [] }));

export async function lookForAgents(): Promise<AgentId[]> {
  const agents = await window.terminall.agentSetup.installed();
  if (agents.join() !== useInstalled.getState().agents.join()) useInstalled.setState({ agents });
  return agents;
}

export function watchInstalledAgents(): () => void {
  void lookForAgents();
  return window.terminall.agentSetup.onInstalls(() => void lookForAgents());
}

export const installedNow = (): AgentId[] => useInstalled.getState().agents;

/** The installed agents, looked for again as what shows them opens. */
export function useInstalledAgents(): AgentId[] {
  useEffect(() => void lookForAgents(), []);
  return useInstalled((s) => s.agents);
}

/** The installed ones terminALL can chat with. */
export function useChatAgents(): ChatAgent[] {
  const installed = useInstalledAgents();
  return CHAT_AGENTS.filter((a) => installed.includes(a));
}
