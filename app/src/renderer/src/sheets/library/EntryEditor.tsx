import { MAX_STEP, MAX_STEPS, STEP_AGENTS, type ChainStep, type EntryDraft, type EntryKind, type StepAgent } from "@shared/library";
import { addStep, KIND_OPTIONS, removeStep, withKind } from "./libraryModel";
import { Actions, Button, Field, INPUT, Label } from "./ui";

const AGENT_ORDER: StepAgent[] = ["codex", "claude", "any"];

/** A new entry or an edited one; Save sends it, Cancel (or Esc) drops the changes. */
export function EntryEditor({ draft, onChange, onSave, onCancel }: {
  draft: EntryDraft; onChange(draft: EntryDraft): void; onSave(): void; onCancel(): void;
}) {
  const set = (fields: Partial<EntryDraft>) => onChange({ ...draft, ...fields });
  const setStep = (i: number, fields: Partial<ChainStep>) =>
    set({ steps: draft.steps.map((s, j) => (j === i ? { ...s, ...fields } : s)) });
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="mb-2 text-sm font-medium text-bright">{draft.id ? "Edit entry" : "New entry"}</h3>
      <Field label="Name">
        <input autoFocus type="text" value={draft.name} onChange={(e) => set({ name: e.target.value })} className={INPUT} />
      </Field>
      <Field label="Kind">
        <select value={draft.kind} onChange={(e) => onChange(withKind(draft, e.target.value as EntryKind))} className={`${INPUT} cursor-pointer`}>
          {KIND_OPTIONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </Field>
      <Field label="Description">
        <input type="text" value={draft.description} onChange={(e) => set({ description: e.target.value })} className={INPUT} />
      </Field>
      {draft.kind === "chain" ? (
        <>
          <Label>Steps, in order — {"{{name}}"} adds a parameter; each step gets the previous step's answer</Label>
          {draft.steps.map((step, i) => (
            <div key={i} className="grid grid-cols-[4rem_8rem_1fr_auto] items-start gap-2 text-xs">
              <span className="pt-1 text-muted">Step {i + 1}</span>
              <select value={step.agent} onChange={(e) => setStep(i, { agent: e.target.value as StepAgent })} className={`${INPUT} cursor-pointer`}>
                {AGENT_ORDER.map((a) => <option key={a} value={a}>{STEP_AGENTS[a]}</option>)}
              </select>
              <textarea rows={2} maxLength={MAX_STEP} value={step.text} onChange={(e) => setStep(i, { text: e.target.value })} className={INPUT} />
              <Button disabled={draft.steps.length <= 2} onClick={() => set({ steps: removeStep(draft.steps, i) })}>Remove</Button>
            </div>
          ))}
          <div>
            <Button disabled={draft.steps.length >= MAX_STEPS} onClick={() => set({ steps: addStep(draft.steps) })}>+ Add a step</Button>
          </div>
        </>
      ) : (
        <>
          <Label>Text — {"{{name}}"} or {"{{name:default}}"} adds a parameter; it is sent as one line</Label>
          <textarea rows={6} value={draft.text} onChange={(e) => set({ text: e.target.value })} className={`${INPUT} font-mono`} />
        </>
      )}
      <Actions>
        <Button primary onClick={onSave}>Save</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </Actions>
    </div>
  );
}
