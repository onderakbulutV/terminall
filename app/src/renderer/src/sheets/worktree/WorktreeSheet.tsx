import { useEffect, useRef, useState } from "react";
import { WORKTREE_KINDS, kindLabel, type WorktreeStart } from "@shared/worktree";
import { launchIn } from "../../terminal/launch";
import { terminals } from "../../terminal/sessions";
import { Actions, Button, INPUT } from "../library/ui";
import type { SheetProps } from "../registry";
import { settle, startForm, withBranch, withDest, type FormErrors, type WorktreeForm } from "./worktreeForm";
import { succeed, warn } from "../../feedback/feedback";
import { workspaceOf } from "@shared/workspaces";
import { useWorkspaces } from "../../store/workspaces";

type Ready = Extract<WorktreeStart, { ok: true }>;

/** Create worktree and open session: a new branch and folder from the selected row's checkout, with a terminal,
 *  Claude Code or Codex opened there. The row is the one selected when the form opened. */
export function WorktreeSheet({ args, close }: SheetProps) {
  const sid = String(args.sid ?? "");
  const [start, setStart] = useState<WorktreeStart | null>(null);

  useEffect(() => {
    if (!sid) return;
    let current = true;
    void window.terminall.queries.query("worktreeStart", { sid }).then((r) => {
      if (current) setStart(r.ok ? r.result : { ok: false, error: r.error });
    });
    return () => {
      current = false;
    };
  }, [sid]);

  if (!sid) return <Empty text="Select a session first: the new worktree starts from its folder." />;
  if (!start) return <Empty text="Reading the checkout…" />;
  if (!start.ok) return <Empty text={start.error} />;
  return <Form sid={sid} start={start} close={close} />;
}

const Empty = ({ text }: { text: string }) => <p className="p-4 text-xs text-muted">{text}</p>;

function Form({ sid, start, close }: { sid: string; start: Ready; close(): void }) {
  const p = start.preview;
  const [form, setForm] = useState<WorktreeForm>(() => startForm(p, start.kind));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<string | null>(null);
  const shown = useRef(true);                      // false once the form is closed: answers become notices
  const branch = useRef<HTMLInputElement>(null);

  useEffect(() => {
    shown.current = true;
    branch.current?.select();
    return () => {
      shown.current = false;
    };
  }, []);

  const submit = async () => {
    if (busy || uncertain) return;
    const sent = { sid, source: p.source, base: p.base, branch: form.branch.trim(), destination: form.dest.trim(), kind: form.kind };
    setBusy(true);
    setErrors({});
    const reply = await window.terminall.queries.query("worktreeCreate", sent);
    const result = settle(reply.ok ? reply.result : { error: reply.error });
    if (result.kind === "created") {
      const w = workspaceOf(p.source, useWorkspaces.getState().workspaces);
      if (w) void useWorkspaces.getState().addWorktree(w.id, { path: result.launch.folder, branch: sent.branch, source: p.source });
      terminals.open({ launch: launchIn(result.launch.folder, result.launch.agent), ...(w ? { workspace: w.id } : {}) });
      succeed(result.message);
      if (shown.current) close();
      return;
    }
    if (!shown.current) {
      warn(result.message);
      return;
    }
    setBusy(false);
    if (result.kind === "rejected") setErrors(result.errors);
    else setUncertain(result.message);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };
  const locked = busy || uncertain !== null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 p-4 text-xs">
      <Row label="From">
        <span className="text-muted">{kindLabel(start.kind)}</span> <span className="text-bright">{start.name}</span>{" "}
        <span className="font-mono text-muted">{p.source}</span>
      </Row>
      <Row label="Starts at">
        <code className="text-accent">{p.short}</code> <span className="text-text">{p.subject}</span>{" "}
        <span className="text-muted">{p.detached ? "detached HEAD" : `on ${p.branch}`}</span>
      </Row>
      <Row label="New branch">
        <input ref={branch} autoFocus type="text" value={form.branch} disabled={locked} spellCheck={false} autoComplete="off"
          onChange={(e) => setForm(withBranch(form, e.target.value, p.source))} onKeyDown={onKey} className={`${INPUT} w-full`} />
        <FieldError text={errors.branch} />
      </Row>
      <Row label="Folder">
        <input type="text" value={form.dest} disabled={locked} spellCheck={false} autoComplete="off"
          onChange={(e) => setForm(withDest(form, e.target.value))} onKeyDown={onKey} className={`${INPUT} w-full font-mono`} />
        <p className="mt-1 text-[11px] text-muted">A new folder next to the checkout. It must not exist yet.</p>
        <FieldError text={errors.destination} />
      </Row>
      <Row label="Open in">
        <div role="radiogroup" aria-label="Open in" className="flex gap-1">
          {WORKTREE_KINDS.map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={form.kind === k} disabled={locked}
              onClick={() => setForm({ ...form, kind: k })}
              className={`cursor-pointer rounded-md border px-3 py-1 disabled:cursor-default ${form.kind === k
                ? "border-accent/50 bg-accent/15 text-bright" : "border-border text-muted hover:text-bright"}`}>
              {label}
            </button>
          ))}
        </div>
      </Row>
      <p className="text-[11px] text-muted">The checkout you start from keeps its branch and uncommitted changes.</p>
      <FieldError text={errors.form ?? errors.source} />
      {uncertain !== null ? (
        <div className="rounded-md border border-warn/50 p-3">
          <h3 className="mb-1 text-sm text-bright">Not sure what was created</h3>
          <p className="text-text">{uncertain}</p>
          <Actions><Button onClick={close}>Close</Button></Actions>
        </div>
      ) : (
        <Actions>
          <Button primary disabled={busy} onClick={() => void submit()}>{busy ? "Creating…" : "Create and open"}</Button>
          <Button onClick={close}>Cancel</Button>
        </Actions>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-baseline gap-2">
      <span className="text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const FieldError = ({ text }: { text?: string }) => (text ? <p className="mt-1 text-err">{text}</p> : null);
