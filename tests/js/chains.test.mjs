// General Agent Chat's chain grouping and tab filter (src/terminall/desktop/web/chains.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { CHAIN_TABS, gateApprovals, groupChains, shownIn, tabCounts } from "../../src/terminall/desktop/web/chains.js";

// newest first, as the page gets them: a three-step chain listed out of step order, a standalone draft,
// a finished two-step chain and another ongoing one
const cards = [
  { id: "c-7", chain: "chain-c-5", step: 3 }, { id: "c-5", chain: "chain-c-5", step: 1 }, { id: "c-6", chain: "chain-c-5", step: 2 },
  { id: "c-4", chain: "" },
  { id: "c-2", chain: "chain-c-2", step: 1 }, { id: "c-3", chain: "chain-c-2", step: 2 },
  { id: "c-8", chain: "chain-c-8", step: 1 }, { id: "c-9", chain: "chain-c-8", step: 2 },
];
const chains = [
  { id: "chain-c-5", cards: ["c-5", "c-6", "c-7"], status: "ongoing" },
  { id: "chain-c-2", cards: ["c-2", "c-3"], status: "completed" },
  { id: "chain-c-8", cards: ["c-8", "c-9"], status: "ongoing" },
];

test("standalone drafts stay out of the chains, and each chain holds only its own steps, in order", () => {
  const g = groupChains(cards, chains);
  assert.deepEqual(g.standalone.map((c) => c.id), ["c-4"]);
  assert.deepEqual(g.chains.map((c) => c.id), ["chain-c-5", "chain-c-2", "chain-c-8"]);
  assert.deepEqual(g.chains[0].members.map((c) => c.id), ["c-5", "c-6", "c-7"]);
  assert.deepEqual(g.chains[1].members.map((c) => c.id), ["c-2", "c-3"]);
  assert.equal(g.chains.flatMap((c) => c.members).length + g.standalone.length, cards.length);   // each card once
});

test("each tab shows only the chains with its status", () => {
  const g = groupChains(cards, chains);
  assert.deepEqual(CHAIN_TABS.map(([tab]) => tab), ["ongoing", "completed"]);
  assert.deepEqual(g.chains.filter((c) => shownIn(c, "ongoing")).map((c) => c.id), ["chain-c-5", "chain-c-8"]);
  assert.deepEqual(g.chains.filter((c) => shownIn(c, "completed")).map((c) => c.id), ["chain-c-2"]);
  assert.deepEqual(tabCounts(g.chains), { ongoing: 2, completed: 1 });
  assert.deepEqual(tabCounts([]), { ongoing: 0, completed: 0 });
});

test("a chain that completes moves tabs once, and a card whose chain isn't listed is still shown", () => {
  const done = chains.map((c) => (c.id === "chain-c-8" ? { ...c, status: "completed" } : c));
  const g = groupChains(cards, done);
  assert.deepEqual(g.chains.filter((c) => shownIn(c, "completed")).map((c) => c.id), ["chain-c-2", "chain-c-8"]);
  assert.deepEqual(g.chains.filter((c) => shownIn(c, "ongoing")).map((c) => c.id), ["chain-c-5"]);
  const partial = groupChains(cards, chains.slice(0, 2));
  assert.deepEqual(partial.standalone.map((c) => c.id), ["c-4", "c-8", "c-9"]);
  assert.deepEqual(groupChains(cards, undefined).standalone.length, cards.length);
});

test("a chain under way disables the approval buttons, and only those it disabled come back", () => {
  const free = { disabled: false, dataset: {} };
  const clicked = { disabled: true, dataset: {} };            // disabled by a click on its way
  const retargeting = { disabled: false, dataset: { card: "c-1" } };
  gateApprovals([free, clicked, retargeting], { chain: "chain-c-5", reason: "…" });
  assert.deepEqual([free.disabled, clicked.disabled, retargeting.disabled], [true, true, true]);
  gateApprovals([free, clicked, retargeting], { chain: "chain-c-5" });   // a refresh while it still runs
  assert.equal(free.dataset.paused, "1");
  gateApprovals([free, clicked, retargeting], null, (b) => b.dataset.card === "c-1");
  assert.deepEqual([free.disabled, clicked.disabled, retargeting.disabled], [false, true, true]);
  assert.deepEqual([free.dataset.paused, retargeting.dataset.paused], [undefined, undefined]);
  gateApprovals([free], null);                                 // no pause: nothing changes
  assert.equal(free.disabled, false);
});
