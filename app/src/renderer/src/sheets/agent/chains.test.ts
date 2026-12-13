import { describe, expect, it } from "vitest";
import type { AgentChain } from "@shared/agent";
import { makeCard, makeTarget } from "./agentTesting";
import { approvalDisabled, CHAIN_TABS, chainApprovalHelp, chainStepLines, chainStepsOf, groupChains, holdsChainApproval, shownIn,
  tabCounts } from "./chains";

// newest first, as the page gets them: a three-step chain listed out of step order, a standalone draft, a finished
// two-step chain and another ongoing one
const cards = [
  { id: "c-7", chain: "chain-c-5", step: 3 }, { id: "c-5", chain: "chain-c-5", step: 1 }, { id: "c-6", chain: "chain-c-5", step: 2 },
  { id: "c-4", chain: "" },
  { id: "c-2", chain: "chain-c-2", step: 1 }, { id: "c-3", chain: "chain-c-2", step: 2 },
  { id: "c-8", chain: "chain-c-8", step: 1 }, { id: "c-9", chain: "chain-c-8", step: 2 },
];
const chain = (id: string, ids: string[], status: AgentChain["status"]): AgentChain =>
  ({ id, cards: ids, status, title: "", route: "", steps: ids.length, reason: "", removable: true, step: 1 });
const chains = [chain("chain-c-5", ["c-5", "c-6", "c-7"], "ongoing"), chain("chain-c-2", ["c-2", "c-3"], "completed"),
  chain("chain-c-8", ["c-8", "c-9"], "ongoing")];

describe("chains", () => {
  it("keep standalone drafts apart, and each chain holds only its own steps, in order", () => {
    const g = groupChains(cards, chains);
    expect(g.standalone.map((c) => c.id)).toEqual(["c-4"]);
    expect(g.chains.map((c) => c.id)).toEqual(["chain-c-5", "chain-c-2", "chain-c-8"]);
    expect(g.chains[0].members.map((c) => c.id)).toEqual(["c-5", "c-6", "c-7"]);
    expect(g.chains[1].members.map((c) => c.id)).toEqual(["c-2", "c-3"]);
    expect(g.chains.flatMap((c) => c.members).length + g.standalone.length).toBe(cards.length);
  });

  it("are listed under the tab of their status", () => {
    const g = groupChains(cards, chains);
    expect(CHAIN_TABS.map(([tab]) => tab)).toEqual(["ongoing", "completed"]);
    expect(g.chains.filter((c) => shownIn(c, "ongoing")).map((c) => c.id)).toEqual(["chain-c-5", "chain-c-8"]);
    expect(g.chains.filter((c) => shownIn(c, "completed")).map((c) => c.id)).toEqual(["chain-c-2"]);
    expect(tabCounts(g.chains)).toEqual({ ongoing: 2, completed: 1 });
    expect(tabCounts([])).toEqual({ ongoing: 0, completed: 0 });
  });

  it("move tabs once completed, and a card whose chain isn't listed is still shown", () => {
    const done = chains.map((c) => (c.id === "chain-c-8" ? { ...c, status: "completed" as const } : c));
    const g = groupChains(cards, done);
    expect(g.chains.filter((c) => shownIn(c, "completed")).map((c) => c.id)).toEqual(["chain-c-2", "chain-c-8"]);
    expect(g.chains.filter((c) => shownIn(c, "ongoing")).map((c) => c.id)).toEqual(["chain-c-5"]);
    expect(groupChains(cards, chains.slice(0, 2)).standalone.map((c) => c.id)).toEqual(["c-4", "c-8", "c-9"]);
    expect(groupChains(cards, undefined).standalone.length).toBe(cards.length);
  });

  it("disable every approval while one runs, and only those it alone held come back", () => {
    const free = { clicked: false, waits: false }, clicked = { clicked: true, waits: false }, retargeting = { clicked: false, waits: true };
    expect([free, clicked, retargeting].map((b) => approvalDisabled({ ...b, paused: true }))).toEqual([true, true, true]);
    expect([free, clicked, retargeting].map((b) => approvalDisabled({ ...b, paused: false }))).toEqual([false, true, true]);
  });

  it("put the chain's approval on its first step, or the first unsent one after an edit, and word where answers go", () => {
    const one = makeCard({ id: "a", chain: "k", step: 1, target: makeTarget({ label: "Codex · acme-api (ttys001)" }), sent: "x" });
    const two = makeCard({ id: "b", chain: "k", step: 2, target: null });
    const steps = chainStepsOf(two, [two, one, makeCard({ id: "z" })]);
    expect(steps.map((s) => s.id)).toEqual(["a", "b"]);
    expect(holdsChainApproval(one, steps)).toBe(true);
    expect(holdsChainApproval(two, steps)).toBe(true);                   // step 1 went; the approval was taken back
    expect(holdsChainApproval({ ...two, chainMode: "steps" }, steps)).toBe(false);
    expect(holdsChainApproval(makeCard(), [])).toBe(false);
    expect(chainStepLines(steps)[1]).toEqual({ project: "acme-api", target: "choose a session", missing: true,
      from: " — receives the answer of Codex · acme-api (ttys001)" });
    expect(chainApprovalHelp(steps)).toMatch(/— Codex · acme-api \(ttys001\)'s answer goes to step 2\.$/);
  });
});
