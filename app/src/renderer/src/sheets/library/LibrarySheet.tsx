import { useEffect, useRef, useState } from "react";
import type { EntryDraft, LibraryEntry, LibraryView, ParamValues } from "@shared/library";
import { stagedNotice, stageFor } from "../../composer/staging";
import { useComposer } from "../../store/composer";
import { useDashboard } from "../../store/dashboard";
import { notify } from "../../store/toasts";
import type { SheetProps } from "../registry";
import { ChainDetail } from "./ChainDetail";
import { EntryDetail, type EntryActions } from "./EntryDetail";
import { EntryEditor } from "./EntryEditor";
import { duplicateDraft, editDraft, missingParams, newDraft, rankEntries, toSave } from "./libraryModel";
import { INPUT } from "./ui";

const api = () => window.terminall.library;
const selectedSid = () => useDashboard.getState().options.feedFor;

/** Saved prompts (for Claude Code and Codex sessions), commands (for terminals) and chain templates. Using one only
 *  fills the message field; the usual two Enters send it. */
export function LibrarySheet({ close }: SheetProps) {
  const [view, setView] = useState<LibraryView | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<EntryDraft | null>(null);
  const [values, setValues] = useState<ParamValues>({});
  const detail = useRef<HTMLDivElement>(null);
  const targetName = useDashboard((s) => s.state?.sessions.find((r) => r.sid === s.options.feedFor)?.name ?? "nothing selected");

  const reload = async (selectId?: string) => {
    const next = await api().view();
    for (const problem of next.problems) notify(problem, "warning", 10);
    setView(next);
    if (selectId) {
      setQuery("");
      setActive(Math.max(0, rankEntries("", next.entries).findIndex((e) => e.id === selectId)));
    }
  };
  useEffect(() => void reload(), []);

  if (!view) return <p className="p-4 text-xs text-muted">Loading…</p>;
  const ranked = rankEntries(query, view.entries);
  const index = Math.min(active, Math.max(0, ranked.length - 1));
  const entry = ranked[index];

  const choose = (i: number) => {
    setActive(i);
    setEditing(null);
    setValues({});
  };

  const stage = async (chosen: LibraryEntry) => {
    const sent = { ...values };
    const r = await stageFor(selectedSid(), (key) => api().stage(chosen.id, sent, key));
    if ("error" in r) {
      notify(r.error, "warning", 6);
      return;
    }
    close();
    const before = useComposer.getState().message;
    useComposer.getState().stage(r);
    const said = stagedNotice(r, selectedSid(), before);
    notify(said.message, said.severity, said.seconds);
  };

  const save = async (draft: EntryDraft) => {
    const r = await api().save(toSave(draft));
    if (r.error) notify(r.error, "warning", 6);
    if (!r.id) return;
    setEditing(null);
    await reload(r.id);
  };

  const actionsFor = (e: LibraryEntry): EntryActions => ({
    edit: () => setEditing(editDraft(e)),
    duplicate: () => setEditing(duplicateDraft(e)),
    remove: async () => {
      const r = await api().remove(e.id);
      if (r.error) notify(r.error, "warning", 5);
      await reload();
    },
  });

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      choose(Math.max(0, Math.min(ranked.length - 1, index + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing && entry) {
      if (entry.kind === "chain" || missingParams(entry, values).length) detail.current?.querySelector<HTMLElement>("[data-param], select")?.focus();
      else void stage(entry);
    } else return;
    e.preventDefault();
  };

  return (
    <div className="flex h-full min-h-0 flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape" && editing) {           // Esc leaves the editor first, then closes the view
          e.preventDefault();
          setEditing(null);
        }
      }}>
      <p className="border-b border-border px-4 py-1.5 text-[11px] text-faint">
        {view.saved ? "" : "Changes last until terminALL quits · "}↑/↓ choose · Enter: put in the message field · Esc: close
      </p>
      <div className="grid min-h-0 flex-1 grid-cols-[18rem_1fr]">
        <div className="flex min-h-0 flex-col gap-2 border-r border-border p-3">
          <input autoFocus type="text" value={query} placeholder="Search prompts and commands…" aria-label="Search the Library"
            onChange={(e) => { setQuery(e.target.value); choose(0); }} onKeyDown={onSearchKey} className={INPUT} />
          <div>
            <button type="button" onClick={() => setEditing(newDraft())}
              className="cursor-pointer rounded-md border border-border px-2 py-0.5 text-xs text-muted hover:text-bright">
              + New entry
            </button>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {ranked.map((e, i) => (
              <li key={e.id} onClick={() => choose(i)}
                className={`flex cursor-pointer items-baseline gap-2 rounded px-2 py-1 text-xs ${i === index && !editing ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`}>
                <span className="w-14 shrink-0 text-[10px] text-faint uppercase">{e.kind}</span>
                <span className="truncate">{e.name}</span>
              </li>
            ))}
            {!ranked.length && <li className="px-2 py-1 text-xs text-muted">Nothing matches</li>}
          </ul>
        </div>
        <div ref={detail} className="min-h-0 overflow-y-auto p-4">
          {editing ? (
            <EntryEditor draft={editing} onChange={setEditing} onSave={() => void save(editing)} onCancel={() => setEditing(null)} />
          ) : entry?.kind === "chain" ? (
            <ChainDetail key={entry.id} entry={entry} values={values} onValues={setValues} actions={actionsFor(entry)} close={close} />
          ) : entry ? (
            <EntryDetail key={entry.id} entry={entry} values={values} onValues={setValues} target={targetName}
              onStage={() => void stage(entry)} actions={actionsFor(entry)} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
