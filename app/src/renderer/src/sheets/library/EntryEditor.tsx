import type { EntryDraft, EntryKind } from "@shared/library";
import { KIND_OPTIONS, withKind } from "./libraryModel";
import { Select } from "../../components/Select";
import { Actions, Button, Field, INPUT, Label } from "./ui";

/** A new entry or an edited one; Save sends it, Cancel (or Esc) drops the changes. */
export function EntryEditor({ draft, onChange, onSave, onCancel }: {
  draft: EntryDraft; onChange(draft: EntryDraft): void; onSave(): void; onCancel(): void;
}) {
  const set = (fields: Partial<EntryDraft>) => onChange({ ...draft, ...fields });
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="mb-2 text-sm font-medium text-bright">{draft.id ? "Edit entry" : "New entry"}</h3>
      <Field label="Name">
        <input autoFocus type="text" value={draft.name} onChange={(e) => set({ name: e.target.value })} className={INPUT} />
      </Field>
      <Field label="Kind">
        <Select value={draft.kind} onChange={(e) => onChange(withKind(draft, e.target.value as EntryKind))}>
          {KIND_OPTIONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </Select>
      </Field>
      <Field label="Description">
        <input type="text" value={draft.description} onChange={(e) => set({ description: e.target.value })} className={INPUT} />
      </Field>
      <Label>Text — {"{{name}}"} or {"{{name:default}}"} adds a parameter; it is sent as one line</Label>
      <textarea rows={6} value={draft.text} onChange={(e) => set({ text: e.target.value })} className={`${INPUT} font-mono`} />
      <Actions>
        <Button primary onClick={onSave}>Save</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </Actions>
    </div>
  );
}
