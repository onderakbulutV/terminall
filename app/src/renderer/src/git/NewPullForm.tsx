import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Select } from "../components/Select";
import { succeed } from "../feedback/feedback";
import { useQuery } from "../sheets/useQuery";
import { useTabs } from "../store/tabs";
import { gitAct } from "./act";
import { titleFromBranch } from "./sourceControlLogic";

/** Opening a pull request for the repository's current branch: its title, description, the branch it goes into and
 *  whether it is a draft. The branch is pushed first; then the new pull request is shown. */
export function NewPullForm({ repo }: { repo: string }) {
  const branches = useQuery("gitBranches", { repo });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [base, setBase] = useState("");
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = branches.state === "ready" ? branches.value : null;
  useEffect(() => {
    if (!list) return;
    setBase((b) => b || list.base);
    setTitle((t) => t || titleFromBranch(list.current ?? ""));
  }, [list]);

  if (branches.state === "loading") return <p className="p-4 text-body text-muted">Loading…</p>;
  if (branches.state === "error") return <p className="p-4 text-body text-muted">{branches.error}</p>;
  const b = branches.value;
  if (!b.current) return <p className="p-4 text-body text-muted">Switch to a branch first: HEAD is detached.</p>;
  const bases = [...new Set([b.base, ...b.local, ...b.remote])].filter((x) => x !== b.current);

  const create = async () => {
    setBusy(true);
    const made = await gitAct("githubCreatePull", { repo, title, body, base, draft }, "Couldn't open the pull request");
    setBusy(false);
    if (!made) return;
    succeed(`Opened #${made.number}`, title.trim());
    useTabs.getState().openGit({ kind: "pull", repo, number: made.number }, `#${made.number}`);
  };
  const field = "rounded-lg border border-border bg-bg px-2.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent";
  return (
    <form className="flex max-w-2xl flex-col gap-3 p-4 text-body" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <h2 className="text-title font-semibold text-bright">New pull request</h2>
      <p className="font-mono text-muted">{b.current} → {base || "…"}</p>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Into</span>
        <Select value={base} onChange={(e) => setBase(e.target.value)} aria-label="Base branch">
          {bases.map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={`h-8 ${field}`} placeholder="What it does" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Description</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className={`resize-y py-1.5 ${field}`}
          placeholder="Why, and how to check it" />
      </label>
      <label className="flex w-fit cursor-pointer items-center gap-2 text-text">
        <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} className="cursor-pointer accent-accent" />
        Open it as a draft
      </label>
      <p className="text-faint">{b.current} is pushed first, so GitHub has its newest commits.</p>
      <div>
        <Button type="submit" variant="primary" disabled={busy || !title.trim() || !base}>{busy ? "Opening…" : "Open pull request"}</Button>
      </div>
    </form>
  );
}
