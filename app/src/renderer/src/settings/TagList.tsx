import { useState } from "react";
import type { QueryArgs, QueryKind } from "@shared/queries";
import { tagUses, type TagChange, type TagInfo } from "@shared/tags";
import { TagChip } from "../components/TagChip";
import { notify } from "../store/toasts";
import { Button, Field, Group, inputClass } from "./controls";

type ChangeKind = Extract<QueryKind, "tagCreate" | "tagRename" | "tagDelete">;

interface Props {
  tags: TagInfo[];
  /** The tags after a change; `deleted`: the id of a tag that is gone. */
  onTags(tags: TagInfo[], deleted?: string): void;
}

/** The tags themselves: add one, rename or delete each (a delete asks first). One change at a time. */
export function TagList({ tags, onTags }: Props) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async <K extends ChangeKind>(kind: K, args: QueryArgs<K>, deleted?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    const reply = await window.terminall.queries.query(kind, args).finally(() => setBusy(false));
    const result: TagChange = reply.ok ? (reply.result as TagChange) : { tags, error: reply.error, removed: 0 };
    setError(result.error);
    onTags(result.tags, result.error ? undefined : deleted);
    if (result.error) return false;
    setEditing(null);
    setConfirming(null);
    if (deleted) {
      const n = result.removed;
      notify(n ? `Tag deleted and taken off ${n} session${n === 1 ? "" : "s"}` : "Tag deleted", "information", 3);
    }
    return true;
  };
  const create = async () => {
    if (await run("tagCreate", { name })) setName("");
  };

  return (
    <>
      <Group title={tags.length ? `Tags (${tags.length})` : "Tags"}>
        <div className="flex gap-2 px-4 py-3">
          <input type="text" maxLength={32} placeholder="New tag, e.g. release" aria-label="New tag name" value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void create(); }}
            className={`${inputClass} flex-1`} />
          <Button tone="primary" onClick={() => void create()}>Add tag</Button>
        </div>
        {tags.map((tag) =>
          editing === tag.id ? <RenameRow key={tag.id} tag={tag} onSave={(v) => void run("tagRename", { id: tag.id, name: v })}
            onCancel={() => { setEditing(null); setError(""); }} />
          : confirming === tag.id ? (
            <Field key={tag.id} name={tag.name}
              help={tag.count ? `Delete “${tag.name}”? It is ${tagUses(tag.count)}; it will be taken off them.` : `Delete “${tag.name}”?`}>
              <Button tone="danger" onClick={() => void run("tagDelete", { id: tag.id }, tag.id)}>Delete</Button>
              <Button autoFocus onClick={() => setConfirming(null)}>Keep it</Button>
            </Field>
          ) : (
            <Field key={tag.id} name={<TagChip tag={tag} />} help={tagUses(tag.count)}>
              <Button aria-label={`Rename ${tag.name}`} onClick={() => { setEditing(tag.id); setConfirming(null); setError(""); }}>Rename</Button>
              <Button aria-label={`Delete ${tag.name}`} onClick={() => { setConfirming(tag.id); setEditing(null); setError(""); }}>Delete</Button>
            </Field>
          ))}
      </Group>
      {error && <p role="alert" className="-mt-3 mb-4 text-[11px] text-err">{error}</p>}
    </>
  );
}

function RenameRow({ tag, onSave, onCancel }: { tag: TagInfo; onSave(name: string): void; onCancel(): void }) {
  const [value, setValue] = useState(tag.name);
  return (
    <Field name={tag.name} help={tagUses(tag.count)}>
      <input type="text" autoFocus maxLength={32} aria-label={`New name for ${tag.name}`} value={value}
        onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") onSave(value);
          else if (e.key === "Escape") {
            e.preventDefault();               // Settings stays open
            onCancel();
          }
        }}
        className={`${inputClass} w-48`} />
      <Button tone="primary" onClick={() => onSave(value)}>Save</Button>
      <Button onClick={onCancel}>Cancel</Button>
    </Field>
  );
}
