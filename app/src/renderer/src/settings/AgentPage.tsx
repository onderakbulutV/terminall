import { useEffect, useState } from "react";
import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { notify } from "../store/toasts";
import { languageName, MODEL_NAMES } from "./agentChoices";
import { AgentKey } from "./AgentKey";
import { AgentProviders } from "./AgentProviders";
import { Field, Group, Note, Select, Toggle, Wide } from "./controls";
import { TextSetting } from "./TextSetting";

/** Settings › General Agent Chat: whether it is on, who drafts, the model, the language and the instructions. */
export function AgentPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
  const models = (
    <Select aria-label="Model" value={s.model} onChange={(e) => void set({ model: e.target.value })}>
      {view.agent.models.map((m) => <option key={m} value={m}>{MODEL_NAMES[m] ?? m}</option>)}
    </Select>
  );
  return (
    <>
      <Group>
        <Field name="Turn on" help="Opens from the command palette.">
          <Toggle label="Turn on General Agent Chat" on={s.enabled} onChange={(enabled) => void set({ enabled })} />
        </Field>
      </Group>
      <section className="mb-5">
        <h3 className="mb-2 px-1 text-title font-semibold text-bright">Drafted by</h3>
        <AgentProviders provider={s.provider} onChange={(provider) => void set({ provider })} />
      </section>
      {s.provider === "claude-code" && (
        <Group title="Claude Code">
          <Field name="Model" help="The model that drafts the task cards and supervises your agents. It is set for every run, so it doesn't depend on Claude Code's own settings. Each run counts toward your plan.">
            {models}
          </Field>
        </Group>
      )}
      {s.provider === "anthropic" && (
        <Group title="Claude API">
          <Field name="Model">{models}</Field>
          <Field name="API key" help="Kept in the macOS Keychain. It isn't written to the settings file or shown again."><AgentKey /></Field>
        </Group>
      )}
      <Group title="Drafts">
        <Field name="Language" help="The language task cards are written in. The built-in splitter keeps your words as they are.">
          <Select aria-label="Draft language" value={s.language} onChange={(e) => void set({ language: e.target.value })}>
            {view.agent.languages.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
          </Select>
        </Field>
      </Group>
      <Group title="Added to every prompt">
        <Wide>
          <TextSetting label="Added to every prompt" rows={3} max={view.agent.maxRules} saved={s.rules} saveLabel="Save"
            placeholder="Nothing is added" fallback={view.agent.defaultRules}
            help={'Typed at the end of every card as "Rules: …", so each session reads it with its task. You see it in the card before you approve. Clear it to add nothing.'}
            onSave={(rules) => void set({ rules }).then((ok) => ok && notify("Saved: new cards end with it", "information", 3))} />
        </Wide>
      </Group>
      <Group title="Instructions">
        <Wide>
          <TextSetting label="Your instructions" rows={4} max={view.agent.maxInstructions} saved={s.instructions} saveLabel="Save instructions"
            placeholder="For example: Add or update tests for every change. Keep code comments in English."
            help="Added after the built-in instructions in every draft, whoever drafts it. They shape the prompts; they aren't typed into your sessions on their own."
            onSave={(instructions) => void set({ instructions }).then((ok) => ok && notify("Instructions saved", "information", 3))} />
        </Wide>
        <Wide><BuiltinInstructions language={s.language} /></Wide>
      </Group>
      <Note>
        terminALL sends only your request, your instructions and the names of the open projects (Claude Code and Codex add
        their usual context of their own). Transcripts, terminal output and code aren't sent to whoever drafts; in a chain, a
        session's answer goes only to the next session. Nothing is typed into a session until you approve its card or its chain.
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
