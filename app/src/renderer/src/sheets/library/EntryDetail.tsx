import { useEffect, useState } from "react";
import type { LibraryEntry, ParamValues } from "@shared/library";
import { kindLine } from "./libraryModel";
import { ParamFields } from "./ParamFields";
import { Actions, Button, Label } from "./ui";

export interface EntryActions {
  edit(): void;
  duplicate(): void;
  remove(): void;
}

/** A prompt or command: its text, its parameters, exactly what goes into the message field, and its buttons. */
export function EntryDetail({ entry, values, onValues, target, onStage, actions }: {
  entry: LibraryEntry; values: ParamValues; onValues(values: ParamValues): void; target: string;
  onStage(): void; actions: EntryActions;
}) {
  const preview = usePreview(entry.id, values);
  const needs = preview.missing.length ? `Still needs: ${preview.missing.join(", ")}. ` : "";
  return (
    <div>
      <h3 className="text-sm font-medium text-bright">{entry.name}</h3>
      <p className="mt-0.5 text-body text-muted">{kindLine(entry)}</p>
      <pre className="mt-3 rounded-md border border-border bg-panel p-2 font-mono text-body whitespace-pre-wrap text-text">{entry.text}</pre>
      <ParamFields params={entry.params} values={values} onChange={onValues} />
      <Label>Exactly what goes into the message field</Label>
      <pre className="rounded-md border border-border bg-panel p-2 font-mono text-body whitespace-pre-wrap text-bright">{preview.text}</pre>
      <p className="mt-1 text-body text-muted">
        {needs}Goes to the selected row: {target}. Enter in the message field, then Enter again, sends it.
      </p>
      <Actions>
        <Button primary onClick={onStage}>Put in the message field</Button>
        <EntryButtons actions={actions} />
      </Actions>
    </div>
  );
}

export function EntryButtons({ actions }: { actions: EntryActions }) {
  return (
    <>
      <Button onClick={actions.edit}>Edit</Button>
      <Button onClick={actions.duplicate}>Duplicate</Button>
      <Button onClick={actions.remove}>Delete</Button>
    </>
  );
}

/** The line the entry would put in the message field, made by the same code that stages it (so it is exact). An
 *  answer for older values is dropped. */
function usePreview(id: string, values: ParamValues): { text: string; missing: string[] } {
  const [preview, setPreview] = useState({ text: "", missing: [] as string[] });
  const key = JSON.stringify(values);
  useEffect(() => {
    let current = true;
    void window.terminall.library.preview(id, JSON.parse(key) as ParamValues).then((r) => {
      if (current) setPreview("error" in r ? { text: r.error, missing: [] } : r);
    });
    return () => {
      current = false;
    };
  }, [id, key]);
  return preview;
}
