// General Agent Chat's chain tabs, without the page: which cards stand alone, which chain each step is
// in, which chains a tab shows, and which approval buttons wait while a chain is under way. Python decides a
// chain's status and when approvals pause; this only sorts and applies. Tested by tests/js/chains.test.mjs.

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

/** While a chain is under way (`paused`, from the server), every approval button is disabled and marked as
 *  disabled by the pause; once approvals resume, only the buttons the pause disabled come back, and only
 *  when their own reason to wait (`waits(button)`, a session change being saved) doesn't hold. A button that
 *  was disabled for another reason (a click on its way) is left as it is. buttons: [{disabled, dataset}]. */
export function gateApprovals(buttons, paused, waits = () => false) {
  for (const b of buttons) {
    if (paused) {
      if (!b.disabled) { b.disabled = true; b.dataset.paused = "1"; }
    } else if (b.dataset.paused) {
      delete b.dataset.paused;
      b.disabled = Boolean(waits(b));
    }
  }
}
