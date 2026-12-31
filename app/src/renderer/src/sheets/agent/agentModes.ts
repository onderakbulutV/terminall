// An agent's three modes as the page names and explains them. DOM-free.
import type { AgentGithub, AgentMission, AgentMode } from "@shared/agent";

export const MODE_CHOICES: readonly { mode: AgentMode; label: string; help: string }[] = [
  { mode: "ask", label: "Ask each step", help: "Every step waits for your approval." },
  { mode: "plan", label: "Approve the plan", help: "Its first building step waits for you with the plan. Once you approve "
    + "it, the agent goes on by itself until the plan changes." },
  { mode: "auto", label: "Auto", help: "It approves its steps itself and works on while you are away. Anything risky is "
    + "turned down and it goes on another way. Only a push, a pull request and a merge wait for you." },
];

export const modeLabel = (mode: AgentMode): string => MODE_CHOICES.find((c) => c.mode === mode)?.label ?? mode;

/** How its steps go, for its details. */
export function stepsGo(a: Pick<AgentMission, "mode" | "auto" | "planPending">): string {
  if (a.auto) return a.mode === "plan" ? "By itself, since you approved the plan" : "Auto mode: approved by the agent, and what its runs ask is allowed";
  if (a.planPending) return "Its next building step waits for you to approve the plan";
  return "After you approve each one";
}

/** What the toast says once the mode changed. */
export function modeChanged(mode: AgentMode): string {
  if (mode === "auto") return "Auto mode on: the agent goes on without asking you";
  if (mode === "plan") return "Plan approval on: the next building step waits for you";
  return "Each step waits for you now";
}

/** What starting tells about approvals. */
export const startApprovals = (mode: AgentMode): string => mode === "ask" ? "Nothing reaches a session before you approve."
  : mode === "plan" ? "Steps wait for you until you approve the plan." : "Auto mode: steps are approved for you.";

/** The two switches for an agent that works on its own: what it may do on GitHub without asking. */
export const GITHUB_SWITCHES: readonly { id: "pull" | "merge"; label: string; help: string }[] = [
  { id: "pull", label: "Push and open a pull request", help: "It pushes its own branch and opens the pull request without asking, when your goal asks for it. "
    + "Pushing with force, to the main branch or with a key in it still waits for you." },
  { id: "merge", label: "Merge its pull request", help: "It also merges that pull request, within the repository's rules. Any other pull request still waits for you." },
];
export const githubOn = (now: AgentGithub, id: "pull" | "merge"): boolean => now === "merge" || now === id;
/** What a switch leaves: merging needs the pull request, so it comes and goes with it. */
export const githubAfter = (id: "pull" | "merge", on: boolean): AgentGithub => (on ? id : id === "merge" ? "pull" : "ask");
