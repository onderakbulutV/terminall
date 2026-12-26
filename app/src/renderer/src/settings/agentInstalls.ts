// Claude Code and Codex on this Mac, as the main process last said, and installing them.
import { useEffect } from "react";
import { create } from "zustand";
import type { AgentInstall } from "@shared/agentInstalls";
import { AGENTS, type Agent } from "@shared/terminal";
import { fail, succeed } from "../feedback/feedback";

const useInstalls = create<{ installs: AgentInstall[] | null }>()(() => ({ installs: null }));

/** Each agent's copy, asked when the page opens and told while one downloads. */
export function useAgentInstalls(): AgentInstall[] | null {
  useEffect(() => {
    const show = (installs: AgentInstall[]) => useInstalls.setState({ installs });
    void window.terminall.agentSetup.installs().then(show);
    return window.terminall.agentSetup.onInstalls(show);
  }, []);
  return useInstalls((s) => s.installs);
}

/** Downloads an agent; it says so when it is done, also when Settings was closed meanwhile. */
export async function installAgent(agent: Agent): Promise<void> {
  const problem = await window.terminall.agentSetup.install(agent);
  if (problem) return fail(problem, `Couldn't install ${AGENTS[agent]}`);
  const now = (await window.terminall.agentSetup.installs()).find((i) => i.agent === agent);
  if (now?.state === "ready") succeed(`${AGENTS[agent]} is installed`);       // not when it was cancelled
}
