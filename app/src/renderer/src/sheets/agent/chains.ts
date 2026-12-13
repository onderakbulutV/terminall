// General Agent Chat's chains, without the page: which cards stand alone, which chain each step is in, which chains
// a tab shows, where a chain's approval sits, and when an approval button waits. The core decides a chain's status
// and when approvals pause; this only sorts. DOM-free, so it is tested in node (the Python window's chains.js).
import type { AgentCard, AgentChain, AgentChosenTarget } from "@shared/agent";

/** The chat's two sections: work under way, and work done. */
export type ChatSection = "ongoing" | "completed";

export interface ChainGroup<C> extends AgentChain {
  members: C[];
}

/** The cards on their own and the chains (both in the order given), each chain with its cards in step order. A card
 *  whose chain isn't listed stays on its own, so it is never hidden. */
export function groupChains<C extends { id: string }>(cards: C[], chains: AgentChain[] | undefined):
  { standalone: C[]; chains: ChainGroup<C>[] } {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const grouped = (chains ?? []).map((chain) => ({ ...chain,
    members: chain.cards.map((id) => byId.get(id)).filter((c): c is C => Boolean(c)) }));
  const inChain = new Set(grouped.flatMap((chain) => chain.members.map((c) => c.id)));
  return { standalone: cards.filter((c) => !inChain.has(c.id)), chains: grouped };
}

export type ChatItem<C> = { kind: "chain"; id: string; chain: ChainGroup<C> } | { kind: "card"; id: string; card: C };

/** The chat's chains and cards under Ongoing and Completed, chains first: a chain by its status, a card on its own
 *  once it is delivered. */
export function chatSections<C extends { id: string; state: string }>(cards: C[], chains: AgentChain[] | undefined):
  Record<ChatSection, ChatItem<C>[]> {
  const g = groupChains(cards, chains);
  const out: Record<ChatSection, ChatItem<C>[]> = { ongoing: [], completed: [] };
  for (const chain of g.chains) out[chain.status === "completed" ? "completed" : "ongoing"].push({ kind: "chain", id: chain.id, chain });
  for (const card of g.standalone) out[card.state === "delivered" ? "completed" : "ongoing"].push({ kind: "card", id: card.id, card });
  return out;
}

/** Why an approval button waits: a chain under way (`paused`, from the core), its own click still on its way, or a
 *  session change of its card being saved (`waits`). Once the pause lifts only those it alone held come back. */
export function approvalDisabled(b: { paused: boolean; clicked: boolean; waits: boolean }): boolean {
  return b.paused || b.clicked || b.waits;
}

/** A step of a chain as its first card shows it. */
export interface ChainStepView {
  id: string;
  step: number;
  project: string;
  target: AgentChosenTarget | null;
  sent: boolean;
}

/** Every step of `card`'s chain, in step order (none for a card on its own). */
export function chainStepsOf(card: AgentCard, cards: AgentCard[]): ChainStepView[] {
  if (!card.chain) return [];
  return cards.filter((c) => c.chain === card.chain).sort((a, b) => a.step - b.step)
    .map((c) => ({ id: c.id, step: c.step, project: c.project, target: c.target, sent: Boolean(c.sent) }));
}

/** Whether the chain's approval sits on this card: its first step, or the first unsent one when an edit took the
 *  approval back. */
export function holdsChainApproval(card: AgentCard, steps: ChainStepView[]): boolean {
  if (!card.chain) return false;
  if (card.step === 1) return true;
  const firstUnsent = steps.find((s) => !s.sent);
  return !card.chainMode && firstUnsent?.id === card.id;
}

const where = (s: ChainStepView | undefined, n: number) => (s?.target ? s.target.label : `step ${n}`);

/** One line per step for the chain's approval: "acme-api: Codex · acme-api (ttys001) — receives the answer of …". */
export function chainStepLines(steps: ChainStepView[]): { project: string; target: string; missing: boolean; from: string }[] {
  return steps.map((s) => {
    const before = steps.find((x) => x.step === s.step - 1);
    return { project: s.project, target: s.target ? s.target.label : "choose a session", missing: !s.target,
      from: s.step > 1 ? ` — receives the answer of ${where(before, s.step - 1)}` : "" };
  });
}

/** What "Run automatically" means for this chain, in words. */
export function chainApprovalHelp(steps: ChainStepView[]): string {
  const forwards = steps.filter((s) => s.step > 1).map((s) => {
    const before = steps.find((x) => x.step === s.step - 1);
    return `${where(before, s.step - 1)}'s answer goes to ${where(s, s.step)}`;
  });
  return "Approve chain: you approve each step. Run automatically: later steps go without asking — "
    + forwards.join("; ") + ".";
}
