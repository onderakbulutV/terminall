// Claude Code and Codex on this Mac, as the main process last said, and installing them.
import { useEffect, useState } from "react";
import { create } from "zustand";
import type { AgentInstall } from "@shared/agentInstalls";
import { AGENTS, type AgentId, type PackagedAgent } from "@shared/agents";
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

const LOOK_EVERY_MS = 5000;

/** The version of an agent you install yourself: null while it isn't installed, undefined until it is known; looked for
 *  again while the page is open. */
export function useOwnVersion(agent: AgentId): string | null | undefined {
  const [version, setVersion] = useState<string | null>();
  useEffect(() => {
    let current = true;
    const look = () => void window.terminall.agentSetup.versions().then((v) => current && setVersion(v[agent] ?? null));
    look();
    const timer = version ? null : setInterval(look, LOOK_EVERY_MS);
    return () => { current = false; if (timer) clearInterval(timer); };
  }, [agent, version]);
  return version;
}

/** Downloads an agent; it says so when it is done, also when Settings was closed meanwhile. */
export async function installAgent(agent: PackagedAgent): Promise<void> {
  const problem = await window.terminall.agentSetup.install(agent);
  if (problem) return fail(problem, `Couldn't install ${AGENTS[agent].name}`);
  const now = (await window.terminall.agentSetup.installs()).find((i) => i.agent === agent);
  if (now?.state === "ready") succeed(`${AGENTS[agent].name} is installed`);       // not when it was cancelled
}
