import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { modelName } from "../sheets/agent/agentTalk";
import { Field, Group, Note, Select, Toggle, Wide } from "./controls";

const EFFORT_NAMES: Record<string, string> = { high: "High", xhigh: "Extra high", max: "Max" };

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
        <Field name="Choose a model for each step" help="Every step runs with a strong model, for that step only: your default models don't change. The agent may give a sub-agent's step to the other kind of worker.">
          <Toggle label="Choose a model for each step" on={s.step_models} onChange={(step_models) => void set({ step_models })} />
        </Field>
        <Field name="Effort for each step" help="How hard each step thinks, with Claude Code and with Codex. High at least: Codex's own default is low.">
          <Select aria-label="Effort for each step" value={s.step_effort} onChange={(e) => void set({ step_effort: e.target.value })}>
            {view.agent.stepEfforts.map((e) => <option key={e} value={e}>{EFFORT_NAMES[e] ?? e}</option>)}
          </Select>
        </Field>
        {s.step_models && view.agent.claudeModels.map((m) => (
          <Field key={m} name={`Claude Code · ${modelName(m)}`} help={m === view.agent.claudeModels[0] ? "Every Claude Code step runs with it." : "Only for the hardest problems."}>
            <Toggle label={`Allow ${modelName(m)}`} on={s.claude_models.includes(m)}
              onChange={(on) => void set({ claude_models: on ? [...s.claude_models, m] : s.claude_models.filter((x) => x !== m) })} />
          </Field>
        ))}
        {s.step_models && view.agent.codexModels.map((m, i) => (
          <Field key={m} name={`Codex · ${m}`} help={i === 0 ? "Codex's newest astra: every Codex step runs with it." : "Allow the agent to choose it for a step."}>
            {/* the newest astra is always allowed: it is the one a Codex step runs with */}
            <Toggle label={`Allow ${m}`} on={i === 0 || s.codex_models.includes(m)} disabled={i === 0}
              onChange={(on) => void set({ codex_models: on ? [...s.codex_models, m] : s.codex_models.filter((x) => x !== m) })} />
          </Field>
        ))}
        {s.step_models && (
          <Wide>
            <p className="text-body text-muted">
              {`Planning steps may also run with ${view.agent.planModels.map(modelName).join(" or ")}`}
              {view.agent.codexDefault ? `, or Codex's own default, ${view.agent.codexDefault}, which plans first.` : "."}
            </p>
          </Wide>
        )}
        {s.step_models && !view.agent.codexModels.length && (
          <Wide><p className="text-body text-muted">Codex hasn't listed its models on this Mac yet: its steps run with its own default until it does.</p></Wide>
        )}
      </Group>
      <Note>
        Agents never choose a smaller or faster model for a step. A step with no model chosen runs with the first one
        allowed, not the agent's own default. A chosen model is used when a step runs in the background (as in auto
        mode); a step sent to a session that is already open keeps that session's model. Each step in the agent's
        conversation says which model it ran with and why.
      </Note>
    </>
  );
}
