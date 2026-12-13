import type { AgentCard } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { chainStepsOf, type ChainGroup } from "../chains";
import { TaskCard } from "../card/TaskCard";
import { useRequests } from "../requestsStore";
import { PILL, TwoClicks } from "../ui";

/** A chain: an accordion, closed until you open it (here or in the sidebar), whose steps are the usual cards.
 *  Opening one sends nothing. `focused`: chosen in the sidebar, so it is marked. */
export function Chain({ chain, cards, focused }: { chain: ChainGroup<AgentCard>; cards: AgentCard[]; focused: boolean }) {
  const { reload } = useAgentContext();
  const open = useRequests((s) => Boolean(s.expanded[chain.id]));
  const remove = async () => {
    const r = await call("agentRemoveChain", { chain: chain.id });
    if (!warnIf(r) && "removed" in r) notify(`Chain removed (${r.removed} card${r.removed === 1 ? "" : "s"})`, "information", 3);
    await reload();
  };
  return (
    <details data-chat-item={chain.id} open={open} onToggle={(e) => useRequests.getState().setExpanded(chain.id, e.currentTarget.open)}
      className={`rounded-xl border bg-panel ${focused ? "border-accent/60" : "border-border"}`}>
      <summary className="flex cursor-pointer flex-col gap-0.5 rounded-xl px-4 py-3 text-body hover:bg-row-hover">
        <span className="flex flex-wrap items-center gap-2">
          <b className="text-title text-bright">{chain.title}</b>
          <span className={PILL}>{`${chain.steps} step${chain.steps === 1 ? "" : "s"}`}</span>
          <span className="flex-1" />
          <span className={chain.status === "completed" ? "text-ok" : "text-accent"}>{chain.status}</span>
          {chain.removable && <TwoClicks label="Remove" ask={`Remove all ${chain.steps} step${chain.steps === 1 ? "" : "s"}?`} act={remove} />}
        </span>
        <span className="text-muted">{chain.route}</span>
        <span className="text-text">{chain.reason}</span>
      </summary>
      <div className="flex flex-col gap-2 px-4 pb-4">
        {chain.members.map((c) => <TaskCard key={c.id} card={c} steps={chainStepsOf(c, cards)} />)}
      </div>
    </details>
  );
}
