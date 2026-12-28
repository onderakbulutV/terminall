import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentInstall } from "@shared/agentInstalls";
import type { Project } from "@shared/dashboard";
import { isChatAgent, type AgentId, type ChatAgent } from "@shared/agents";
import type { Workspace } from "@shared/workspaces";

export const STEPS = ["connect", "folder", "ask"] as const;
export type Step = (typeof STEPS)[number];

export interface Progress {
  connected: ChatAgent[];
  /** Whether there is a folder to work in. */
  folder: boolean;
}

export const isDone = (step: Step, p: Progress): boolean =>
  step === "connect" ? p.connected.length > 0 : step === "folder" ? p.folder : false;

/** The step that is open: the one chosen, else the first that isn't done or skipped. */
export const openStep = (p: Progress, chosen: Step | null, skipped: readonly Step[] = []): Step =>
  chosen ?? STEPS.find((s) => !isDone(s, p) && !skipped.includes(s)) ?? "ask";

/** The agents that can answer a chat: installed, and signed in. */
export function connectedAgents(installs: AgentInstall[] | null, accounts: AgentAccount[] | null): ChatAgent[] {
  const signedIn = (agent: AgentId) => accounts?.some((a) => a.agent === agent && (a.state === "subscription" || a.state === "other"));
  return (installs ?? []).filter((i) => i.state === "ready" && signedIn(i.agent)).map((i) => i.agent).filter(isChatAgent);
}

/** Why the first request can't be sent yet ("" when it can). */
export function whyNotYet(p: Progress): string {
  if (!p.connected.length) return "Connect a coding agent first.";
  return p.folder ? "" : "Choose a folder first.";
}

const MAX_PROJECTS = 5;

/** Folders to offer: where sessions ran lately, but never the whole home folder, nor one that was added. */
export const offeredProjects = (projects: readonly Project[], home: string, workspaces: readonly Workspace[]): Project[] =>
  projects.filter((p) => p.path !== home && !workspaces.some((w) => w.folders.includes(p.path))).slice(0, MAX_PROJECTS);

/** Whether the guide opens by itself: once, for someone who has nothing here yet. */
export const isNewHere = (known: { seen: boolean; demo: boolean; workspaces: number; chats: number }): boolean =>
  !known.seen && !known.demo && known.workspaces === 0 && known.chats === 0;
