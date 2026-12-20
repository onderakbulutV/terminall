import { MODEL_PROVIDERS } from "@shared/agentModels";
import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { Field, Group, Note, Select, Toggle } from "./controls";
import { STEP_MODEL_KEYS } from "./modelChoices";
import { StepModelsGroup } from "./ModelPickers";
import { useAgentModels } from "./useAgentModels";

const EFFORT_NAMES: Record<string, string> = { high: "High", xhigh: "Extra high", max: "Max" };

/** Settings › Agents: how long a step an agent sends to a session may be, and the models it may choose for a step. */
export function AgentsPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
  const { lists, loading } = useAgentModels(s.step_models);
  return (
    <>
      <Group title="Steps">
        <Field name="Longest step" help="The most characters a step's goal, changes, constraints and checks may have together.">
          <Select aria-label="Longest step" value={String(s.step_limit)} onChange={(e) => void set({ step_limit: Number(e.target.value) })}>
            {view.agent.stepLimits.map((n) => <option key={n} value={n}>{`${n.toLocaleString("en-US")} characters`}</option>)}
          </Select>
        </Field>
      </Group>
      <Note>
        Agents aim for about 1,500 characters a step: a short prompt keeps a session on the work. A longer step is sent
        back once to be shortened; if it is still too long, it is written whole to a file outside the project and the
        session gets a short prompt that points to it.
      </Note>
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
