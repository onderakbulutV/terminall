import { useState } from "react";
import type { DiffLine } from "@shared/changes";
import { Button } from "../components/Button";
import { PlusIcon } from "../components/icons";
import { anchorOf, codeOf, isOn, movedNotes } from "./reviewNotes";
import { useReviewNotes } from "./useReviewNotes";

export interface ReviewTarget {
  repo: string;
  path: string;
}

export function CommentButton({ target, line }: { target: ReviewTarget; line: DiffLine }) {
  const at = anchorOf(line);
  if (!at) return <span className="w-7 shrink-0" />;
  const word = at.side === "old" ? "removed line" : "line";
  return (
    <span className="flex w-7 shrink-0 items-center justify-center">
      <button type="button" aria-label={`Comment on ${word} ${at.line}`} title={`Comment on ${word} ${at.line}`}
        onClick={() => useReviewNotes.getState().start(target.repo, target.path, at.side, at.line)}
        className="flex size-5 cursor-pointer items-center justify-center rounded-md bg-accent text-bg opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
        <PlusIcon className="size-3.5" />
      </button>
    </span>
  );
}

export function LineNotes({ target, line }: { target: ReviewTarget; line: DiffLine }) {
  const notes = useReviewNotes((s) => s.notes).filter((n) => isOn(n, target.repo, target.path, line));
  const open = useReviewNotes((s) => s.open);
  const at = anchorOf(line);
  if (!at) return null;
  const here = open && open.repo === target.repo && open.path === target.path && open.side === at.side && open.line === at.line;
  if (!notes.length && !here) return null;
  return (
    <div className="flex flex-col gap-2 py-2 pr-4 pl-[7.75rem] font-sans whitespace-normal">
      {notes.map((n) => (here && open.editing === n.id
        ? <NoteField key={n.id} target={target} line={line} editing={n.id} initial={n.text} />
        : <NoteCard key={n.id} id={n.id} text={n.text} onEdit={() => useReviewNotes.getState().start(target.repo, target.path, at.side, at.line, n.id)} />))}
      {here && !open.editing && <NoteField target={target} line={line} editing={null} initial="" />}
    </div>
  );
}

function NoteCard({ id, text, onEdit }: { id: string; text: string; onEdit(): void }) {
  return (
    <div className="max-w-3xl rounded-lg border border-border bg-bar px-3 py-2">
      <p className="whitespace-pre-wrap text-body text-bright">{text}</p>
      <div className="mt-1.5 flex gap-1">
        <Button variant="ghost" size="sm" onClick={onEdit}>Edit</Button>
        <Button variant="ghost" size="sm" onClick={() => useReviewNotes.getState().remove(id)}>Delete</Button>
      </div>
    </div>
  );
}

function NoteField({ target, line, editing, initial }: { target: ReviewTarget; line: DiffLine; editing: string | null; initial: string }) {
  const [text, setText] = useState(initial);
  const at = anchorOf(line);
  if (!at) return null;
  const keep = () => {
    if (!text.trim()) return;
    useReviewNotes.getState().save({ repo: target.repo, path: target.path, side: at.side, line: at.line, code: codeOf(line), text: text.trim() }, editing);
  };
  return (
    <div className="max-w-3xl rounded-lg border border-border-focus bg-bar p-2">
      <textarea autoFocus rows={3} spellCheck value={text} aria-label="Comment for the agent"
        placeholder="What should the agent change here?"
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.metaKey) { e.preventDefault(); keep(); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); useReviewNotes.getState().cancel(); }
        }}
        className="w-full resize-y rounded-md border border-border bg-bg px-2.5 py-1.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent" />
      <div className="mt-1.5 flex items-center justify-end gap-2">
        <span className="mr-auto text-body text-faint">⌘Enter to keep it</span>
        <Button variant="ghost" size="sm" onClick={() => useReviewNotes.getState().cancel()}>Cancel</Button>
        <Button variant="primary" size="sm" disabled={!text.trim()} onClick={keep}>{editing ? "Save" : "Add comment"}</Button>
      </div>
    </div>
  );
}

export function MovedNotes({ target, lines }: { target: ReviewTarget; lines: DiffLine[] }) {
  const moved = movedNotes(useReviewNotes((s) => s.notes), target.repo, target.path, lines);
  if (!moved.length) return null;
  return (
    <div className="flex flex-col gap-2 border-b border-border px-4 py-3 font-sans">
      <p className="text-body text-muted">
        {moved.length === 1 ? "A comment's line has" : `${moved.length} comments' lines have`} changed since. They are still sent, with the line as it was.
      </p>
      {moved.map((n) => (
        <div key={n.id} className="max-w-3xl rounded-lg border border-border bg-bar px-3 py-2">
          <p className="font-mono text-body text-faint">{n.side === "old" ? "removed line" : "line"} {n.line}: {n.code.trim()}</p>
          <p className="mt-1 whitespace-pre-wrap text-body text-bright">{n.text}</p>
          <div className="mt-1.5 flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => useReviewNotes.getState().remove(n.id)}>Delete</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
