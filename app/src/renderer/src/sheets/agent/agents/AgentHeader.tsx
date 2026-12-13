import type { AgentMission } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call, failed } from "../agentApi";
import { statusLabel } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { Button, Icon, IconButton, TwoClicks } from "../ui";
import { TONE_DOT } from "./AgentsSidebar";

const TOOL = "cursor-pointer rounded-md border border-border px-2 py-0.5 text-[11px] text-muted hover:text-bright aria-pressed:border-accent/60 aria-pressed:text-bright";

/** Who the agent is, its state, auto mode, its actions, the line about where it stands, its phases and its checks. */
export function AgentHeader({ agent: a }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const showAll = useAgents((s) => Boolean(s.showAll[a.id]));
  const inspector = useAgents((s) => s.inspector);
  const status = statusLabel(a);
  const met = new Set(a.criteriaMet.filter((c) => c.met).map((c) => c.criterion));
  const count = a.criteria.filter((c) => met.has(c)).length;
  const all = count > 0 && count === a.criteria.length;

  const say = (r: unknown, ok: string, seconds: number) =>
    notify(failed(r) ? r.error : ok, failed(r) ? "warning" : "information", seconds);
  const pause = async () => {
    const r = await call("agentsPause", { id: a.id, paused: !a.paused });
    if (failed(r)) notify(r.error, "warning", 5);
    await reload();
  };
  const stop = async () => { say(await call("agentsStop", { id: a.id }), "Agent stopped. A step already typed into a session goes on there.", 5); await reload(); };
  const remove = async () => { say(await call("agentsRemove", { id: a.id }), "Agent removed", 3); await reload(); };

  return (
    <header className="flex shrink-0 flex-col gap-1 border-b border-border px-4 py-2">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 truncate text-sm font-semibold text-bright" title={a.name}>{a.name}</h2>
        <span className="flex items-center gap-1 text-[11px] text-muted"><span className={`h-2 w-2 rounded-full ${TONE_DOT[status.tone]}`} />{status.label}</span>
        {a.mode === "auto" && !a.over && (
          <span title="The agent approves its steps itself and allows what its background runs ask, without asking you"
            className="flex items-center gap-1 rounded-full bg-accent/15 px-2 text-[10px] text-accent"><Icon name="forward" />Auto mode on</span>
        )}
        <span className="flex-1" />
        <button type="button" aria-pressed={showAll} className={TOOL} onClick={() => useAgents.getState().toggle("showAll", a.id)}
          title="Also show the supervisor's routine decisions and terminALL's notes, each with its raw JSON">All messages</button>
        {!a.over && <Button small onClick={() => void pause()}>{a.paused ? "Resume" : "Pause"}</Button>}
        {!a.over && <TwoClicks label="Stop" ask="Stop it?" act={stop} />}
        {a.removable && (a.over || a.state === "needs you") && <TwoClicks label="Remove" ask="Remove it?" act={remove} />}
        <IconButton name="info" label="About this agent" pressed={inspector} onClick={() => useAgents.getState().set({ inspector: !inspector })} />
      </div>
      <p className="truncate text-xs text-text" title={a.note || a.goal}>{a.note || a.goal}</p>
      <div className="flex flex-wrap items-center gap-2">
        {a.phases.length > 0 && (
          <ol aria-label="Progress" className="flex flex-wrap gap-1 text-[10px]">
            {a.phases.map((p, i) => (
              <li key={i} aria-current={i === a.phase ? "step" : undefined}
                className={`rounded-full px-2 ${i < a.phase ? "bg-ok/15 text-ok" : i === a.phase ? "bg-accent/15 text-accent" : "text-faint"}`}>{p}</li>
            ))}
          </ol>
        )}
        <button type="button" title="Show the checks in the inspector" onClick={() => useAgents.getState().set({ inspector: true })}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] ${all ? "border-ok/50 text-ok" : "border-border text-muted hover:text-bright"}`}>
          <Icon name={all ? "check" : "list"} />{`Done when · ${count} of ${a.criteria.length}`}
        </button>
      </div>
    </header>
  );
}
