import { useState } from "react";
import type { AgentMission } from "@shared/agent";
import { Button, IconOnlyButton } from "../../../components/Button";
import { CheckIcon, DotsIcon } from "../../../components/icons";
import { askToConfirm } from "../../../dialogs/confirm";
import { Menu, MenuItem } from "../../../sidebar/Menu";
import { notify } from "../../../store/toasts";
import { call, failed } from "../agentApi";
import { statusLabel } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { TONE_DOT } from "./toneDot";

/** The agent's one line: its name, its state, where it is in its phases, Details (the inspector) and a menu with the
 *  rest (pause, stop, remove, every message). Everything longer is behind Details. */
export function AgentHeader({ agent: a }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const showAll = useAgents((s) => Boolean(s.showAll[a.id]));
  const inspector = useAgents((s) => s.inspector);
  const [menu, setMenu] = useState(false);
  const status = statusLabel(a);
  const close = () => setMenu(false);

  const say = (r: unknown, ok: string, seconds: number) =>
    notify(failed(r) ? r.error : ok, failed(r) ? "warning" : "information", seconds);
  const pause = async () => {
    const r = await call("agentsPause", { id: a.id, paused: !a.paused });
    if (failed(r)) notify(r.error, "warning", 5);
    await reload();
  };
  const stop = async () => {
    if (!(await askToConfirm({ title: `Stop ${a.name}?`, body: "It stops for good. A step already typed into a session goes on there.", confirm: "Stop", danger: true }))) return;
    say(await call("agentsStop", { id: a.id }), "Agent stopped. A step already typed into a session goes on there.", 5);
    await reload();
  };
  const remove = async () => {
    if (!(await askToConfirm({ title: `Remove ${a.name}?`, body: "It and its conversation leave the list.", confirm: "Remove", danger: true }))) return;
    say(await call("agentsRemove", { id: a.id }), "Agent removed", 3);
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
        {a.phases.length > 0 && <Phases phases={a.phases} at={a.phase} />}
      </div>
      <Button variant="ghost" aria-pressed={inspector} onClick={() => useAgents.getState().set({ inspector: !inspector })}
        title="Its goal, its checks, who works for it and what it costs">Details</Button>
      <div className="relative">
        <IconOnlyButton label="More" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <DotsIcon className="size-4" />
        </IconOnlyButton>
        {menu && (
          <Menu onClose={close}>
            {!a.over && <MenuItem onClick={() => { close(); void pause(); }}>{a.paused ? "Resume" : "Pause"}</MenuItem>}
            <MenuItem onClick={() => { close(); useAgents.getState().toggle("showAll", a.id); }}>
              {showAll ? "Show the main messages only" : "Show every message"}
            </MenuItem>
            {!a.over && <MenuItem danger onClick={() => { close(); void stop(); }}>Stop…</MenuItem>}
            {a.removable && (a.over || a.state === "needs you") && <MenuItem danger onClick={() => { close(); void remove(); }}>Remove…</MenuItem>}
          </Menu>
        )}
      </div>
    </header>
  );
}

/** Where the agent is: its phases in a row, those done ticked, the current one in the accent. */
function Phases({ phases, at }: { phases: string[]; at: number }) {
  return (
    <ol aria-label="Progress" className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-body">
      {phases.map((p, i) => (
        <li key={i} aria-current={i === at ? "step" : undefined} className="flex items-center gap-1.5">
          {i > 0 && <span aria-hidden className="text-faint">›</span>}
          <span className={`flex items-center gap-1 ${i < at ? "text-muted" : i === at ? "font-medium text-accent" : "text-faint"}`}>
            {i < at && <CheckIcon className="size-3.5" />}{p}
          </span>
        </li>
      ))}
    </ol>
  );
}
