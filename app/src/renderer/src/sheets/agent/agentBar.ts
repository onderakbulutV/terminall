// The header's General Agent Chat item, without the page: the chains under way, the background runs, or the cards
// waiting for an approval, in a few words. DOM-free, so it is tested in node.
import type { AgentSummary } from "@shared/agent";

export type BarTone = "accent" | "bright" | "muted" | "warn" | "err";
export interface BarPart {
  text: string;
  tone: BarTone;
}

const CHAIN_STATE: Record<string, [string, BarTone]> = {        // short: the header has little room
  "waiting for the earlier step": ["waiting", "muted"], "needs input": ["needs a session", "warn"],
  "awaiting approval": ["approve", "warn"], sending: ["sending", "accent"], staged: ["sending", "accent"],
  submitted: ["sending", "accent"], blocked: ["blocked", "err"], failed: ["failed", "err"],
  "delivery uncertain": ["check delivery", "warn"], "running in the background": ["running", "accent"],
  "waiting for your answer": ["asks you", "warn"],
};
const NEEDS = ["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", "waiting for your answer"];
const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);

/** What the header item says (null: nothing to show), and its tooltip. */
export function agentBar(a: AgentSummary | null | undefined): { parts: BarPart[]; title: string } | null {
  if (!a || (!a.chains.length && !a.ready && !a.runs)) return null;
  const mark: BarPart = { text: "⇉ ", tone: "accent" };
  let parts: BarPart[];
  if (!a.chains.length && a.runs) {                             // background runs on cards of their own
    parts = [mark, { text: `${a.runs} in the background`, tone: "bright" },
      a.asking ? { text: ` · ${a.asking} ${plural(a.asking, "asks", "ask")} you`, tone: "warn" } : { text: " · running", tone: "muted" }];
  } else if (a.chains.length === 1) {
    const c = a.chains[0];
    const [what, tone] = CHAIN_STATE[c.state] ?? [c.state, "muted"];
    parts = [mark, { text: c.project, tone: "bright" }, { text: ` ${c.step}/${c.steps} `, tone: "muted" },
      { text: (c.agent ? c.agent + " · " : "") + what, tone }];
  } else if (a.chains.length) {
    const needs = a.chains.filter((c) => NEEDS.includes(c.state)).length;
    parts = [mark, { text: `${a.chains.length} chains`, tone: "bright" },
      needs ? { text: ` · ${needs} ${plural(needs, "needs", "need")} you`, tone: "warn" } : { text: " · running", tone: "muted" }];
  } else {
    parts = [mark, { text: `${a.ready} ${plural(a.ready, "card")} to approve`, tone: "warn" }];
  }
  const title = a.chains.map((c) => `${c.project}: step ${c.step} of ${c.steps} — ${c.state}`).join("\n")
    + (a.chains.length ? "\n" : "") + "General Agent Chat (g)";
  return { parts, title };
}
