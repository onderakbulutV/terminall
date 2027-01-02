import { useEffect, useRef, useState } from "react";
import type { NoteSuggestion, ProjectNotesRow } from "@shared/projectNotes";
import { Button } from "../components/Button";
import { fileSessions, useFileStates, type FileSession, type TextSource } from "../files/fileSessions";
import { TextEditor } from "../files/TextEditor";
import { call, failed, warnIf } from "../sheets/agent/agentApi";
import { useAgentView } from "../sheets/agent/useAgentView";
import type { SheetProps } from "../sheets/registry";
import { AgentOffNote } from "../sidebar/AgentOffNote";
import { lengthLine, notesSession, suggestionFrom } from "./notesRows";

const SAVE_AFTER_MS = 700;
const HINT = "Write what an agent should know about this project, for example how to run its tests.";

const source = (root: string): TextSource => ({
  path: "notes.md",
  hint: HINT,
  read: async () => {
    const r = await call("agentsNotes", { root });
    return "text" in r ? { kind: "text", text: r.text, version: r.version, eol: "\n", size: r.text.length } : null;
  },
  save: async (text, _eol, version, force) => {
    const r = await call("agentsNotesSave", { root, text, version, force });
    return "ok" in r ? r : { ok: false, conflict: false, error: r.error };
  },
});

/** A project's notes: what Ally suggests to add, then the notes themselves, saved as you write. */
export function NotesSheet({ args }: SheetProps) {
  const { view, error, reload } = useAgentView(2000);
  if (!view) return <p className="p-6 text-body text-muted">{error || "Loading…"}</p>;
  if (!view.enabled) return <div className="p-6"><AgentOffNote /></div>;
  const row = view.notes.find((r) => r.root === args.root);
  if (!row) return <p className="p-6 text-body text-muted">Choose a project in Notes, on the left.</p>;
  return <ProjectNotes key={row.root} row={row} reload={reload} />;
}

function ProjectNotes({ row, reload }: { row: ProjectNotesRow; reload(): Promise<void> }) {
  const id = notesSession(row.root);
  const [session, setSession] = useState<FileSession | undefined>(() => fileSessions.get(id));
  const [problem, setProblem] = useState("");
  const state = useFileStates((s) => s.files[id]);
  const tried = useRef<string | null>(null);

  useEffect(() => {
    const open = fileSessions.get(id);
    if (open) { void open.refresh(); return; }
    let current = true;
    void call("agentsNotes", { root: row.root }).then((r) => {
      if (!current) return;
      if (failed(r)) return setProblem(r.error);
      setSession(fileSessions.open(id, source(row.root), { kind: "text", text: r.text, version: r.version, eol: "\n", size: r.text.length }));
    });
    return () => { current = false; };
  }, [id, row.root]);

  // saved a moment after you stop writing, and when you leave; a text that couldn't be saved waits for the next change
  useEffect(() => {
    if (!session || !state?.dirty || state.saving || state.stale || session.text === tried.current) return;
    const timer = setTimeout(() => { tried.current = session.text; void session.save(false, false); }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [session, state]);
  useEffect(() => () => {
    const open = fileSessions.get(id);
    if (open?.dirty && !useFileStates.getState().files[id]?.stale) void open.save(false, false);
  }, [id]);

  const settle = async (s: NoteSuggestion, text: string | null) => {
    await session?.save(false);                                  // what you wrote goes first
    const r = text === null ? await call("agentsNoteDismiss", { id: s.agent, note: s.id }) : await call("agentsNoteKeep", { id: s.agent, note: s.id, text });
    if (warnIf(r)) return;
    await session?.refresh();
    await reload();
  };
  const long = session && state ? lengthLine(session.text) : "";

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-border px-6 py-3">
        <h2 className="truncate text-heading font-semibold text-bright" title={row.label}>{row.name}</h2>
        <p className={`text-body ${long ? "text-warn" : "text-muted"}`}>
          {long || "Ally reads these notes whenever an agent works in this project. They aren't part of its repository."}
        </p>
      </header>
      {row.suggestions.length > 0 && (
        <section aria-label="Suggested by Ally" className="max-h-[45%] shrink-0 overflow-y-auto border-b border-border bg-bar/40 px-6 py-3">
          <h3 className="mb-2 text-body font-medium text-bright">Suggested by Ally</h3>
          <ul className="flex flex-col gap-2">
            {row.suggestions.map((s) => <Suggestion key={`${s.agent}-${s.id}`} suggestion={s} settle={(text) => settle(s, text)} />)}
          </ul>
        </section>
      )}
      <div className="relative min-h-0 flex-1">
        {problem && <p className="p-6 text-body text-muted">{problem}</p>}
        {session && <TextEditor session={session} active />}
      </div>
    </div>
  );
}

/** One suggestion: keep it as it is or as you change it, or dismiss it. */
function Suggestion({ suggestion: s, settle }: { suggestion: NoteSuggestion; settle(text: string | null): Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (words: string | null) => {
    setBusy(true);
    await settle(words);
    setBusy(false);
  };
  const keep = () => void act(text ?? s.text);
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border bg-panel px-3 py-2.5">
      <div className="min-w-0 flex-1">
        {text === null ? <p className="text-title break-words text-text">{s.text}</p> : (
          <input aria-label="The note" value={text} maxLength={300} autoFocus onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter" && text.trim()) keep();
              if (e.key === "Escape") { e.stopPropagation(); setText(null); }
            }}
            className="h-8 w-full rounded-md border border-border-focus bg-bg px-2 text-title text-bright outline-none focus:border-accent" />
        )}
        <p className="mt-0.5 truncate text-body text-muted">{suggestionFrom(s)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(null)}>Dismiss</Button>
        {text === null && <Button size="sm" disabled={busy} onClick={() => setText(s.text)}>Edit</Button>}
        <Button size="sm" variant="primary" disabled={busy || text?.trim() === ""} onClick={keep}>Keep</Button>
      </div>
    </li>
  );
}
