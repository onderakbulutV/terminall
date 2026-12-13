import type { AgentCard } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { CHAIN_TABS, chainStepsOf, shownIn, tabCounts, type ChainGroup, type ChainTab } from "../chains";
import { TaskCard } from "../card/TaskCard";
import { useRequests } from "../requestsStore";
import { PILL, TwoClicks } from "../ui";

/** The chains, under Ongoing and Completed tabs: each one an accordion, closed until you open it, whose steps are
 *  the usual cards. Opening one or switching tabs sends nothing. */
export function ChainList({ chains, cards }: { chains: ChainGroup<AgentCard>[]; cards: AgentCard[] }) {
  const tab = useRequests((s) => s.chainTab);
  if (!chains.length) return null;
  const counts = tabCounts(chains);
  return (
    <section aria-label="Chains" className="flex flex-col gap-2">
      <ChainTabs tab={tab} counts={counts} />
      <div role="tabpanel" aria-labelledby={`agent-chain-tab-${tab}`} className="flex flex-col gap-2">
        {/* the other tab's chains stay drawn, hidden, so what you opened or typed in them stays */}
        {chains.map((chain) => <Chain key={chain.id} chain={chain} cards={cards} hidden={!shownIn(chain, tab)} />)}
        {!counts[tab] && (
          <p className="text-body text-muted">
            {tab === "completed" ? "No completed chains yet — a chain is listed here once its last step's session has finished."
              : "No chains under way."}
          </p>
        )}
      </div>
    </section>
  );
}

function ChainTabs({ tab, counts }: { tab: ChainTab; counts: Record<ChainTab, number> }) {
  const setTab = useRequests((s) => s.setChainTab);
  const onKey = (e: React.KeyboardEvent, at: ChainTab) => {
    const order = CHAIN_TABS.map(([t]) => t);
    const i = order.indexOf(at);
    const next = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: order.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const to = order[(next + order.length) % order.length];
    setTab(to);
    document.getElementById(`agent-chain-tab-${to}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Chains" className="flex gap-1">
      {CHAIN_TABS.map(([id, label]) => (
        <button key={id} id={`agent-chain-tab-${id}`} type="button" role="tab" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
          onClick={() => setTab(id)} onKeyDown={(e) => onKey(e, id)}
          className={`cursor-pointer rounded-md px-2.5 py-0.5 text-body ${id === tab ? "bg-accent/15 text-bright" : "text-muted hover:text-bright"}`}>
          {label} <span className="text-faint">{counts[id]}</span>
        </button>
      ))}
    </div>
  );
}

function Chain({ chain, cards, hidden }: { chain: ChainGroup<AgentCard>; cards: AgentCard[]; hidden: boolean }) {
  const { reload } = useAgentContext();
  const open = useRequests((s) => Boolean(s.expanded[chain.id]));
  const remove = async () => {
    const r = await call("agentRemoveChain", { chain: chain.id });
    if (!warnIf(r) && "removed" in r) notify(`Chain removed from the list (${r.removed} card${r.removed === 1 ? "" : "s"})`, "information", 3);
    await reload();
  };
  return (
    <details hidden={hidden} open={open} onToggle={(e) => useRequests.getState().setExpanded(chain.id, e.currentTarget.open)}
      className={`rounded-lg border border-border ${chain.status === "completed" ? "opacity-80" : ""}`}>
      <summary className="flex cursor-pointer flex-col gap-0.5 px-3 py-2 text-body hover:bg-row-hover">
        <span className="flex flex-wrap items-center gap-2">
          <b className="text-bright">{chain.title}</b>
          <span className={PILL}>{`${chain.steps} step${chain.steps === 1 ? "" : "s"}`}</span>
          <span className={chain.status === "completed" ? "text-ok" : "text-accent"}>{chain.status}</span>
          {chain.removable && <TwoClicks label="Remove chain" ask={`Remove all ${chain.steps} step${chain.steps === 1 ? "" : "s"}?`} act={remove} />}
        </span>
        <span className="text-muted">{chain.route}</span>
        <span className="text-text">{chain.reason}</span>
      </summary>
      <div className="flex flex-col gap-2 px-3 pb-3">
        {chain.members.map((c) => <TaskCard key={c.id} card={c} steps={chainStepsOf(c, cards)} />)}
      </div>
    </details>
  );
}
