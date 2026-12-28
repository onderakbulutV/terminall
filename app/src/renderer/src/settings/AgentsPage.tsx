import { MODEL_PROVIDERS } from "@shared/agentModels";
import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { Field, Group, Note, Select, Toggle } from "./controls";
import { STEP_MODEL_KEYS } from "./modelChoices";
import { StepModelsGroup } from "./ModelPickers";
import { useAgentModels } from "./useAgentModels";
import { CODEX_FULL } from "@shared/dashboard";
import { minutesLabel } from "./timeLimits";

const EFFORT_NAMES: Record<string, string> = { high: "High", xhigh: "Extra high", max: "Max" };

/** Settings › Agents: whether they are on, how long a step may be, how long an agent and a step may take, the commit rules its pull
 *  requests are checked against, and the models it may choose. */
export function AgentsPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
  const { lists, loading } = useAgentModels(s.step_models);
  return (
    <>
      <Group>
        <Field name="Use agents" help="Agents open from the left bar, the command palette or g.">
          <Toggle label="Use agents" on={s.enabled} onChange={(enabled) => void set({ enabled })} />
        </Field>
      </Group>
      <Group title="Steps">
        <Field name="Longest step" help="The most characters a step's goal, changes, constraints and checks may have together.">
          <Select aria-label="Longest step" value={String(s.step_limit)} onChange={(e) => void set({ step_limit: Number(e.target.value) })}>
            {view.agent.stepLimits.map((n) => <option key={n} value={n}>{`${n.toLocaleString("en-US")} characters`}</option>)}
          </Select>
        </Field>
      </Group>
      <Group title="Time limits" tip={"An agent past its time waits for you before its next round; a background run past "
        + "its time is stopped, and its step waits for you. When a plan's 5-hour or weekly window is "
        + `${CODEX_FULL}% used or used up, the agent goes on with another coding agent, or waits and goes on by itself once the window starts over.`}>
        <Field name="Agent on its own" help="How long an agent may work since you last answered it, approved a step or changed its mode.">
          <Select aria-label="Agent on its own" value={String(s.agent_minutes)} onChange={(e) => void set({ agent_minutes: Number(e.target.value) })}>
            {view.agent.agentMinutes.map((n) => <option key={n} value={n}>{minutesLabel(n)}</option>)}
          </Select>
        </Field>
        <Field name="One step's run" help="How long one step's background run may take.">
          <Select aria-label="One step's run" value={String(s.step_minutes)} onChange={(e) => void set({ step_minutes: Number(e.target.value) })}>
            {view.agent.stepMinutes.map((n) => <option key={n} value={n}>{minutesLabel(n)}</option>)}
          </Select>
        </Field>
      </Group>
      <Note>
        Agents aim for about 1,500 characters a step: a short prompt keeps a session on the work. A longer step is sent
        back once to be shortened; if it is still too long, it is written whole to a file outside the project and the
        session gets a short prompt that points to it.
      </Note>
      <Group title="Pull requests" tip={"terminALL pushes an agent's branch and opens its pull request only when you click "
        + "Deliver, and merges it only when you click Merge. It always stops a push that holds this Mac's home folder, "
        + "your user name, a key or token, a .env file or a symlink."}>
        <Field name="Check the commit rules" help="Each commit message one English sentence with no trailer lines and nothing about where or how the change was tried, and the same for the pull request's text.">
          <Toggle label="Check the commit rules" on={s.commit_rules} onChange={(commit_rules) => void set({ commit_rules })} />
        </Field>
        <Field name="Ask before pushing a fix" help="While terminALL watches a pull request, each fix the agent commits waits for you to push it. Off: up to three fixes are pushed while you watch.">
          <Toggle label="Ask before pushing a fix" on={s.watch_asks} onChange={(watch_asks) => void set({ watch_asks })} />
        </Field>
      </Group>
      <Group title="Working side by side" tip={"While an agent works on its own, its supervisor may add up to two read-only helpers "
        + "beside a step that changes files: a reviewer or explorer that reads a copy of the branch's last commit at the same time. "
        + "They may only read, and their answers reach the supervisor before its next decision. They use your plan's usage too."}>
        <Field name="Steps side by side" help="Two steps that change different files may run at the same time, each in a worktree of its own. Off: one after the other.">
          <Toggle label="Steps side by side" on={s.side_by_side} onChange={(side_by_side) => void set({ side_by_side })} />
        </Field>
        <Field name="Read-only helpers" help="Off: nothing reads beside a step. A helper doesn't start while that plan's window is nearly used up.">
          <Toggle label="Read-only helpers" on={s.helpers} onChange={(helpers) => void set({ helpers })} />
        </Field>
      </Group>
      <Group title="Models">
        <Field name="Choose a model for each step" help="The agent chooses each step's model among those each worker's CLI lists and you allow, for that step only: your default models don't change.">
          <Toggle label="Choose a model for each step" on={s.step_models} onChange={(step_models) => void set({ step_models })} />
        </Field>
        <Field name="Effort for each step" help="How hard each step thinks, high at least. A step whose model doesn't support it runs at that model's own effort.">
          <Select aria-label="Effort for each step" value={s.step_effort} onChange={(e) => void set({ step_effort: e.target.value })}>
            {view.agent.stepEfforts.map((e) => <option key={e} value={e}>{EFFORT_NAMES[e] ?? e}</option>)}
          </Select>
        </Field>
      </Group>
      {s.step_models && MODEL_PROVIDERS.map((p) => (
        <StepModelsGroup key={p} provider={p} list={lists[p]} loading={loading} saved={s[STEP_MODEL_KEYS[p]]}
          onChange={(ids) => void set({ [STEP_MODEL_KEYS[p]]: ids })} />
      ))}
      <Note>
        The models are the ones each worker's CLI lists on this Mac, asked again every few minutes. A step with no model
        chosen runs with its CLI's default. A chosen model is used when a step runs in the background (as in auto mode); a
        step sent to a session that is already open keeps that session's model. Each step in the agent's conversation says
        which model it ran with and why.
      </Note>
    </>
  );
}
