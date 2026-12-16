import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { succeed } from "../feedback/feedback";
import { modelName } from "../sheets/agent/agentTalk";
import { Field, Group, Note, Select, Toggle, Wide } from "./controls";
import { TextSetting } from "./TextSetting";

/** Settings › Agents: how long a step an agent sends to a session may be, and the models it may choose for a step. */
export function AgentsPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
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
        <Field name="Choose a model for each step" help="The agent picks the model, and for a sub-agent's step even the other kind of worker, that suits each step best, only for that step: your default models don't change.">
          <Toggle label="Choose a model for each step" on={s.step_models} onChange={(step_models) => void set({ step_models })} />
        </Field>
        {s.step_models && view.agent.claudeModels.map((m) => (
          <Field key={m} name={`Claude Code · ${modelName(m)}`}>
            <Toggle label={`Allow ${modelName(m)}`} on={s.claude_models.includes(m)}
              onChange={(on) => void set({ claude_models: on ? [...s.claude_models, m] : s.claude_models.filter((x) => x !== m) })} />
          </Field>
        ))}
        {s.step_models && (
          <Wide>
            <p className="mb-1.5 text-title text-bright">Codex models</p>
            <TextSetting label="Codex models" rows={3} max={600} saved={s.codex_models.join("\n")} saveLabel="Save"
              placeholder={`One model name a line${view.agent.codexDefault ? ` (your default is ${view.agent.codexDefault})` : ""}`}
              onSave={(text) => void set({ codex_models: text.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean) })
                .then((ok) => ok && succeed("Saved", "Agents may choose these for Codex's steps."))} />
          </Wide>
        )}
      </Group>
      <Note>
        A chosen model is used when a step runs in the background (as in auto mode); a step sent to a session that is
        already open keeps that session's model. Each step in the agent's conversation says which model it chose and why.
      </Note>
    </>
  );
}
