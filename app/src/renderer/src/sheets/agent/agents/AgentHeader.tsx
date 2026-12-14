import type { AgentMission } from "@shared/agent";
import { Button, IconOnlyButton } from "../../../components/Button";
import { DotsIcon } from "../../../components/icons";
import { askToConfirm } from "../../../dialogs/confirm";
import { MenuButton, MenuItem } from "../../../components/Menu";
import { StepMark } from "./StepMark";
import { call, failed } from "../agentApi";
import { statusLabel } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { TONE_DOT } from "./toneDot";
import { succeed, warn } from "../../../feedback/feedback";

/** The agent's one line: its name, its state, where it is in its phases, Details (the inspector) and a menu with the
 *  rest (pause, stop, remove, every message). Everything longer is behind Details. */
export function AgentHeader({ agent: a }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const showAll = useAgents((s) => Boolean(s.showAll[a.id]));
  const inspector = useAgents((s) => s.inspector);
  const status = statusLabel(a);

  const say = (r: unknown, ok: string) => (failed(r) ? warn(r.error) : succeed(ok));
  const pause = async () => {
    const r = await call("agentsPause", { id: a.id, paused: !a.paused });
    if (failed(r)) warn(r.error);
    await reload();
  };
  const stop = async () => {
    if (!(await askToConfirm({ title: `Stop ${a.name}?`, body: "It stops for good. A step already typed into a session goes on there.", confirm: "Stop", danger: true }))) return;
    say(await call("agentsStop", { id: a.id }), "Agent stopped");
    await reload();
  };
  const remove = async () => {
    if (!(await askToConfirm({ title: `Remove ${a.name}?`, body: "It and its conversation leave the list.", confirm: "Remove", danger: true }))) return;
    say(await call("agentsRemove", { id: a.id }), "Agent removed");
    await reload();
  };

  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 truncate text-heading font-semibold text-bright" title={a.goal}>{a.name}</h2>
          <span className="flex shrink-0 items-center gap-1.5 text-body text-muted">
            <span className={`size-2 rounded-full ${TONE_DOT[status.tone]}`} />{status.label}
          </span>
          {a.mode === "auto" && !a.over && (
            <span title="It approves its steps itself and allows what its background runs ask, without asking you"
              className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-body leading-none font-medium text-accent">Auto</span>
          )}
        </div>
        {a.phases.length > 0 && <Phases phases={a.phases} at={a.phase} working={!a.over && !a.paused} waiting={a.state === "needs you"} />}
      </div>
      <Button variant="ghost" aria-pressed={inspector} onClick={() => useAgents.getState().set({ inspector: !inspector })}
        title="Its goal, its checks, who works for it and what it costs">Details</Button>
      <MenuButton button={({ toggle, props }) => (
        <IconOnlyButton label="More" {...props} onClick={toggle}><DotsIcon className="size-4" /></IconOnlyButton>
      )}>
        {!a.over && <MenuItem onClick={() => void pause()}>{a.paused ? "Resume" : "Pause"}</MenuItem>}
        <MenuItem onClick={() => useAgents.getState().toggle("showAll", a.id)}>
          {showAll ? "Show the main messages only" : "Show every message"}
        </MenuItem>
        {!a.over && <MenuItem danger onClick={() => void stop()}>Stop…</MenuItem>}
        {a.removable && (a.over || a.state === "needs you") && <MenuItem danger onClick={() => void remove()}>Remove…</MenuItem>}
      </MenuButton>
    </header>
  );
}

/** Where the agent is: its phases in a row, each with its circle (green when done, turning for the current one
 *  while the agent works, an empty ring for those ahead), joined by a line. */
function Phases({ phases, at, working, waiting }: { phases: string[]; at: number; working: boolean; waiting: boolean }) {
  return (
    <ol aria-label="Progress" className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
      {phases.map((p, i) => {
        const state = i < at || (i === at && at === phases.length - 1) ? "done" : i === at ? (working ? "running" : "stopped") : "next";
        return (
          <li key={i} aria-current={i === at ? "step" : undefined} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className={`h-px w-4 ${i <= at ? "bg-ok/60" : "bg-border"}`} />}
            <StepMark state={state} waiting={waiting && i === at} />
            <span className={i === at ? "font-medium text-bright" : i < at ? "text-muted" : "text-faint"}>{p}</span>
          </li>
        );
      })}
    </ol>
  );
}
