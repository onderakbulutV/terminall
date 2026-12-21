import { useEffect, useState } from "react";
import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { languageName, PROVIDER_NAMES } from "./agentChoices";
import { AgentChecks } from "./AgentChecks";
import { AgentProviders } from "./AgentProviders";
import { Field, Group, Note, Select, Toggle, Wide } from "./controls";
import { DRAFT_LISTS, DRAFT_MODEL_KEYS, isDraftingCli } from "./modelChoices";
import { DraftModelField } from "./ModelPickers";
import { useAgentModels } from "./useAgentModels";
import { TextSetting } from "./TextSetting";
import { succeed } from "../feedback/feedback";

/** Settings › Supervisor: whether agents are on, who supervises them, the model, the language and the instructions. */
export function AgentPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
  const cli = isDraftingCli(s.provider) ? s.provider : null;
  const { lists, loading } = useAgentModels(cli !== null);
  return (
    <>
      <Group>
        <Field name="Turn on" help="Agents open from the left bar, the command palette or g.">
          <Toggle label="Turn on Agents" on={s.enabled} onChange={(enabled) => void set({ enabled })} />
        </Field>
      </Group>
      <section className="mb-5">
        <h3 className="mb-2 px-1 text-title font-semibold text-bright">Supervised by</h3>
        <AgentProviders provider={s.provider} onChange={(provider) => void set({ provider })} />
      </section>
      {cli && (
        <Group title={PROVIDER_NAMES[cli]}>
          <DraftModelField list={lists[DRAFT_LISTS[cli]]} loading={loading} value={s[DRAFT_MODEL_KEYS[cli]]}
            onChange={(id) => void set({ [DRAFT_MODEL_KEYS[cli]]: id })} />
        </Group>
      )}
      <Group title="Steps">
        <Field name="Language" help="The language the supervisor writes each step in.">
          <Select aria-label="Step language" value={s.language} onChange={(e) => void set({ language: e.target.value })}>
            {view.agent.languages.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
          </Select>
        </Field>
      </Group>
      <Group title="Added to every prompt" tip="Added to the end of every step an agent sends. Clear it to add nothing.">
        <Wide>
          <TextSetting label="Added to every prompt" rows={3} max={view.agent.maxRules} saved={s.rules} saveLabel="Save"
            placeholder="Nothing is added" fallback={view.agent.defaultRules}
            onSave={(rules) => void set({ rules }).then((ok) => ok && succeed("Saved", "New steps end with it."))} />
        </Wide>
      </Group>
      <Group title="Instructions" tip="Given to the supervisor of every agent. They shape its steps and aren't typed on their own.">
        <Wide>
          <TextSetting label="Your instructions" rows={4} max={view.agent.maxInstructions} saved={s.instructions} saveLabel="Save instructions"
            placeholder="For example: Add or update tests for every change. Keep code comments in English."
            onSave={(instructions) => void set({ instructions }).then((ok) => ok && succeed("Instructions saved"))} />
        </Wide>
        <Wide><BuiltinInstructions language={s.language} /></Wide>
      </Group>
      <AgentChecks saved={s.checks} onSave={(checks) => set({ checks })} />
      <Note>
        The supervisor gets the agent's goal, your instructions, the names of its projects, the reports of its steps
        and the end of a failed check's output (each coding agent adds its usual context of its own). It reads no
        code, transcripts or terminal output itself. Nothing is typed into a session until you approve the step, or
        the agent is in auto mode.
      </Note>
    </>
  );
}

function BuiltinInstructions({ language }: { language: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    let current = true;
    void window.terminall.agentSetup.builtin().then((t) => current && setText(t));
    return () => { current = false; };
  }, [language]);
  return (
    <details>
      <summary className="cursor-pointer text-body text-muted hover:text-bright">Built-in instructions</summary>
      <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-bar p-2.5 font-mono text-body whitespace-pre-wrap text-text">{text}</pre>
    </details>
  );
}
