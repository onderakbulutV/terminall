// Who can supervise agents: each coding agent on the user's own plan. The models come from each agent's CLI
// (modelChoices.ts), never from a fixed list.
import { AGENT_IDS, AGENTS, supervisorId } from "@shared/agents";
import type { AgentSettings } from "@shared/settings";

export const PROVIDER_CHOICES: [AgentSettings["provider"], string, string][] = [
  ...AGENT_IDS.map((a): [AgentSettings["provider"], string, string] => [supervisorId(a), AGENTS[a].name, `Uses your ${AGENTS[a].plan} plan.`]),
];

/** Each agent's name. */
export const PROVIDER_NAMES: Record<string, string> = Object.fromEntries(AGENT_IDS.map((a) => [supervisorId(a), AGENTS[a].name]));

export const languageName = (language: string): string => (language === "same" ? "The goal's own language" : language);
