import type { AgentMission } from "@shared/agent";
import { MenuItem } from "../../../components/Menu";
import { askToConfirm } from "../../../dialogs/confirm";
import { succeed, warn } from "../../../feedback/feedback";
import { call, failed } from "../agentApi";
import { keptLine } from "../agentState";
import { useAgents } from "../agentsStore";

type Reload = () => Promise<void>;

export async function pauseAgent(a: AgentMission, reload: Reload): Promise<void> {
  const r = await call("agentsPause", { id: a.id, paused: !a.paused });
  if (failed(r)) warn(r.error);
  await reload();
}

export async function stopAgent(a: AgentMission, reload: Reload): Promise<void> {
  if (!(await askToConfirm({ title: `Stop ${a.name}?`, body: "It stops for good. A step already typed into a session goes on there.",
    confirm: "Stop", danger: true }))) return;
  const r = await call("agentsStop", { id: a.id });
  if (failed(r)) warn(r.error);
  else succeed("Agent stopped");
  await reload();
}

/** Removes the agent and its conversation; one still at work is stopped first. */
export async function removeAgent(a: AgentMission, reload: Reload): Promise<void> {
  const working = !a.over;
  if (!(await askToConfirm(working
    ? { title: `Stop and remove ${a.name}?`, body: "It stops first: its background run ends, and a step already typed into a "
      + "session goes on there. Then it and its conversation leave the list.", confirm: "Stop and remove", danger: true }
    : { title: `Remove ${a.name}?`, body: "It and its conversation leave the list.", confirm: "Remove", danger: true }))) return;
  const r = await call("agentsRemove", { id: a.id });
  if (failed(r)) warn(r.error);
  else {
    if (useAgents.getState().selected === a.id) useAgents.getState().set({ selected: null });
    succeed("Agent removed", keptLine(r.kept));
  }
  await reload();
}

/** Pause or resume, stop and remove, as menu items (the agent's … menu and its row's right-click menu). */
export function agentMenuItems(a: AgentMission, reload: Reload, close: () => void = () => {}) {
  const run = (f: () => Promise<void>) => () => { close(); void f(); };
  return [
    !a.over && <MenuItem key="pause" onClick={run(() => pauseAgent(a, reload))}>{a.paused ? "Resume" : "Pause"}</MenuItem>,
    !a.over && <MenuItem key="stop" danger onClick={run(() => stopAgent(a, reload))}>Stop…</MenuItem>,
    <MenuItem key="remove" danger onClick={run(() => removeAgent(a, reload))}>Remove…</MenuItem>,
  ].filter(Boolean);
}
