// General Agent Chat's chain tabs, without the page: which cards stand alone, which chain each step is
// in, and which chains a tab shows. Python decides a chain's status; this only sorts. Tested by
// tests/js/chains.test.mjs.

export const CHAIN_TABS = [["ongoing", "Ongoing"], ["completed", "Completed"]];

/** The cards on their own (in the order given) and the chains (in the order given), each chain with
 *  its cards in step order. A card whose chain isn't listed stays on its own, so it is never hidden. */
export function groupChains(cards, chains) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const grouped = (chains || []).map((chain) => ({ ...chain, members: chain.cards.map((id) => byId.get(id)).filter(Boolean) }));
  const inChain = new Set(grouped.flatMap((chain) => chain.members.map((c) => c.id)));
  return { standalone: cards.filter((c) => !inChain.has(c.id)), chains: grouped };
}

/** How many chains each tab shows. */
export function tabCounts(chains) {
  const counts = Object.fromEntries(CHAIN_TABS.map(([tab]) => [tab, 0]));
  for (const chain of chains) if (chain.status in counts) counts[chain.status] += 1;
  return counts;
}

/** Whether a chain is listed under a tab. */
export const shownIn = (chain, tab) => chain.status === tab;
