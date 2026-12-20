// The status bar's Agents item, without the page: the agents' steps running in the background and what they ask, in
// a few words. DOM-free, so it is tested in node.
import type { AgentSummary } from "@shared/agent";

export type BarTone = "accent" | "bright" | "muted" | "warn" | "err";
export interface BarPart {
  text: string;
  tone: BarTone;
}

const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);

/** What the status bar item says (null: nothing to show), and its tooltip. */
export function agentBar(a: AgentSummary | null | undefined): { parts: BarPart[]; title: string } | null {
  if (!a || !a.runs) return null;
  const parts: BarPart[] = [{ text: "⇉ ", tone: "accent" }, { text: `${a.runs} in the background`, tone: "bright" },
    a.asking ? { text: ` · ${a.asking} ${plural(a.asking, "asks", "ask")} you`, tone: "warn" } : { text: " · running", tone: "muted" }];
  return { parts, title: "Agents' steps running in the background\nAgents (g)" };
}
