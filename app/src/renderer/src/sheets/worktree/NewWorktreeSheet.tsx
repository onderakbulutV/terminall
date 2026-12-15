import { useEffect, useRef, useState } from "react";
import { WORKTREE_KINDS, type WorkspaceWorktreeStart } from "@shared/worktree";
import { Button } from "../../components/Button";
import { fail, succeed, warn } from "../../feedback/feedback";
import { useWorkspaces } from "../../store/workspaces";
import { launchIn } from "../../terminal/launch";
import { terminals } from "../../terminal/sessions";
import { refreshGitRepos } from "../../git/sharedRepos";
import type { SheetProps } from "../registry";
import { settle, startForm, withBranch, withDest, type FormErrors, type WorktreeForm } from "./worktreeForm";

type Ready = Extract<WorkspaceWorktreeStart, { ok: true }>;

const KIND_ORDER = (["claude", "codex", "terminal"] as const).map((k) => WORKTREE_KINDS.find(([kind]) => kind === k)!);

const FIELD = "h-8 w-full min-w-0 rounded-lg border border-border bg-bar px-2.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent disabled:opacity-60";

export function NewWorktreeSheet({ args, close }: SheetProps) {
  const workspace = String(args.workspace ?? "");
  const folder = String(args.folder ?? "");
  const [start, setStart] = useState<WorkspaceWorktreeStart | null>(null);

  useEffect(() => {
    let current = true;
    void window.terminall.queries.query("worktreeStartIn", { workspace, folder }).then((r) => {
      if (current) setStart(r.ok ? r.result : { ok: false, error: r.error });
    });
    return () => {
      current = false;
    };
  }, [workspace, folder]);

  if (!start) return <p className="p-6 text-body text-muted">Reading the checkout…</p>;
  if (!start.ok) return <p className="p-6 text-body text-muted">{start.error}</p>;
  return <Form workspace={workspace} folder={folder} start={start} close={close} />;
}

function Form({ workspace, folder, start, close }: { workspace: string; folder: string; start: Ready; close(): void }) {
  const p = start.preview;
  const name = useWorkspaces((s) => s.workspaces.find((w) => w.id === workspace)?.name ?? p.repo);
  const [form, setForm] = useState<WorktreeForm>(() => startForm(p, "claude"));
  const [copyEnv, setCopyEnv] = useState(true);
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<string | null>(null);
  const shown = useRef(true);
  const branchField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    shown.current = true;
    branchField.current?.select();
    return () => {
      shown.current = false;
    };
  }, []);

  const submit = async () => {
    if (busy || uncertain) return;
    setBusy(true);
    setErrors({});
    const reply = await window.terminall.queries.query("worktreeCreateIn", { workspace, folder, source: p.source, base: p.base,
      branch: form.branch.trim(), destination: form.dest.trim(), kind: form.kind, copyEnv: copyEnv && start.envFiles.length > 0 });
    if (!reply.ok || "error" in reply.result) {
      setBusy(false);
      fail(reply.ok ? (reply.result as { error: string }).error : reply.error, "Couldn't create the worktree");
      return;
    }
    const outcome = reply.result;
    const result = settle(outcome);
    if (result.kind === "created") {
      await useWorkspaces.getState().addWorktree(workspace, { path: result.launch.folder, branch: outcome.branch, source: outcome.source });
      terminals.open({ launch: launchIn(result.launch.folder, result.launch.agent), name: outcome.branch, workspace });
      void refreshGitRepos();
      succeed(`Created the worktree ${outcome.branch}`, outcome.copied.length ? `Copied ${outcome.copied.join(", ")} into it.` : "");
      if (shown.current) close();
      return;
    }
    if (!shown.current) return warn(result.message);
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
    <div className="mx-auto flex max-w-2xl flex-col gap-5 px-6 py-6 text-body">
      <header>
        <h2 className="text-heading font-semibold text-bright">New worktree in {name}</h2>
        <p className="mt-1 text-muted">
          A new branch in its own folder, so an agent can work there while {p.detached ? "this checkout" : p.branch} stays as it is.
        </p>
      </header>
      <Field label="Starts from">
        <p className="text-text"><code className="font-mono text-accent">{p.short}</code> {p.subject}
          <span className="text-muted"> · {p.detached ? "detached HEAD" : p.branch}</span></p>
      </Field>
      <Field label="Branch" error={errors.branch}>
        <input ref={branchField} autoFocus aria-label="Branch" value={form.branch} disabled={locked} spellCheck={false} autoComplete="off"
          onChange={(e) => setForm(withBranch(form, e.target.value, p.source))} onKeyDown={onKey} className={`${FIELD} font-mono`} />
      </Field>
      <Field label="Folder" error={errors.destination} hint="A new folder beside the checkout. It must not exist yet.">
        <input aria-label="Folder" value={form.dest} disabled={locked} spellCheck={false} autoComplete="off"
          onChange={(e) => setForm(withDest(form, e.target.value))} onKeyDown={onKey} className={`${FIELD} font-mono`} />
      </Field>
      <Field label="Start">
        <div role="radiogroup" aria-label="Start" className="flex gap-2">
          {KIND_ORDER.map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={form.kind === k} disabled={locked} onClick={() => setForm({ ...form, kind: k })}
              className={`h-8 flex-1 cursor-pointer rounded-lg border text-body disabled:cursor-default ${form.kind === k
                ? "border-accent bg-accent/15 text-bright" : "border-border text-muted hover:border-border-focus hover:text-bright"}`}>
              {label}
            </button>
          ))}
        </div>
      </Field>
      {start.envFiles.length > 0 && (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" checked={copyEnv} disabled={locked} onChange={(e) => setCopyEnv(e.target.checked)}
            className="mt-0.5 size-4 cursor-pointer accent-[var(--color-accent)]" />
          <span>
            <span className="text-bright">Copy {start.envFiles.join(", ")} into it</span>
            <span className="block text-muted">Only files git ignores are copied, so they never show in git or go into a commit.</span>
          </span>
        </label>
      )}
      {(errors.form ?? errors.source) && <p className="text-err">{errors.form ?? errors.source}</p>}
      {uncertain !== null ? (
        <div className="rounded-lg border border-warn/50 p-3">
          <p className="font-semibold text-bright">Not sure what was created</p>
          <p className="mt-1 text-text">{uncertain}</p>
          <div className="mt-3 flex justify-end"><Button onClick={close}>Close</Button></div>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => void submit()}>{busy ? "Creating…" : "Create and start"}</Button>
        </div>
      )}
    </div>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-medium text-muted">{label}</span>
      {children}
      {hint && <p className="text-faint">{hint}</p>}
      {error && <p className="text-err">{error}</p>}
    </div>
  );
}
