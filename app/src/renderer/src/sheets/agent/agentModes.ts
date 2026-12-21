// An agent's three modes as the page names and explains them. DOM-free.
import type { AgentMission, AgentMode } from "@shared/agent";

export const MODE_CHOICES: readonly { mode: AgentMode; label: string; help: string }[] = [
  { mode: "ask", label: "Ask each step", help: "Every step waits for your approval." },
  { mode: "plan", label: "Approve the plan", help: "Its first building step waits for you with the plan. Once you approve "
    + "it, the agent goes on by itself until the plan changes." },
  { mode: "auto", label: "Auto", help: "It approves its steps itself and allows what its background runs ask. Anything "
    + "risky still waits for you." },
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
