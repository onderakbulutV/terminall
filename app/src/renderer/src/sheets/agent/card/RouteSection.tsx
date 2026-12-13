import type { AgentCard } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { useRequests } from "../requestsStore";
import { INPUT } from "../ui";

/** Where a card goes: the project (when it has to be chosen) and the Session field, with the session routing chose,
 *  the others that can take it, and the chosen one marked Unavailable once it closed. With none to choose, it says
 *  what would make one. Changing the session holds the card's approvals until it is saved. */
export function RouteSection({ card }: { card: AgentCard }) {
  const { reload } = useAgentContext();
  const saving = useRequests((s) => Boolean(s.retargeting[card.id]));
  const target = card.target;
  if (!card.projects.length && !card.editable && !target) return null;

  const chooseProject = async (root: string) => {
    if (!root) return;
    warnIf(await call("agentProject", { cardId: card.id, root }), 4);
    await reload();
  };
  const chooseSession = async (sid: string) => {
    if (!sid) return;
    const id = card.id;                       // the card this field was drawn for
    useRequests.getState().setRetargeting(id, true);
    const r = await call("agentTarget", { cardId: id, sid });
    useRequests.getState().setRetargeting(id, false);
    warnIf(r);
    await reload();
  };
  const why = target && !target.available ? target.lost : !card.choices.length && card.editable ? card.sessionHint : "";
  const listed = target && card.choices.some((c) => c.sid === target.sid);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
      {card.projects.length > 0 && (
        <label className="flex items-center gap-1">
          <span className="text-muted">Project</span>
          <select value="" disabled={!card.editable} onChange={(e) => void chooseProject(e.target.value)} className={`${INPUT} cursor-pointer`}>
            <option value="">Choose a project…</option>
            {card.projects.map((p) => <option key={p.root} value={p.root}>{p.label}</option>)}
          </select>
        </label>
      )}
      {(card.editable || target) && (
        <label className="flex min-w-0 items-center gap-1">
          <span className="text-muted">Session</span>
          <select aria-label="Session" value={target && target.available ? target.sid : ""}
            disabled={!card.retargetable || !card.choices.length || saving}
            onChange={(e) => void chooseSession(e.target.value)} className={`${INPUT} max-w-[28rem] cursor-pointer`}>
            {!target && <option value="" disabled>{card.choices.length ? "Choose a session…" : card.sessionHint || "No session can take it"}</option>}
            {target && !target.available && <option value="" disabled>{`Unavailable — ${target.label}`}</option>}
            {target && target.available && !listed && <option value={target.sid}>{target.label}</option>}
            {card.choices.map((c) => <option key={c.sid} value={c.sid}>{c.label}</option>)}
          </select>
        </label>
      )}
      {why && <span className="text-warn">{why}</span>}
    </div>
  );
}
