import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Select } from "../components/Select";
import { succeed } from "../feedback/feedback";
import { useQuery } from "../sheets/useQuery";
import { useTabs } from "../store/tabs";
import { gitAct } from "./act";
import { titleFromBranch } from "./sourceControlLogic";

/** Opening a pull request: the branch it comes from (the current one at first) and the branch it goes into, its
 *  title, description and whether it is a draft. The branch it comes from is pushed first; then the new pull request
 *  is shown. */
export function NewPullForm({ repo }: { repo: string }) {
  const branches = useQuery("gitBranches", { repo });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [head, setHead] = useState("");
  const [base, setBase] = useState("");
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = branches.state === "ready" ? branches.value : null;
  useEffect(() => {
    if (!list) return;
    setHead((h) => h || list.current || list.local[0] || "");
    setBase((b) => b || list.base);
    setTitle((t) => t || titleFromBranch(list.current ?? ""));
  }, [list]);

  if (branches.state === "loading") return <p className="p-4 text-body text-muted">Loading…</p>;
  if (branches.state === "error") return <p className="p-4 text-body text-muted">{branches.error}</p>;
  const b = branches.value;
  const heads = b.local;
  const bases = [...new Set([b.base, ...b.local, ...b.remote])].filter((x) => x !== head);
  const pickHead = (value: string) => {
    setHead(value);
    if (!title || title === titleFromBranch(head)) setTitle(titleFromBranch(value));
    if (value === base) setBase(b.base !== value ? b.base : "");
  };

  const create = async () => {
    setBusy(true);
    const made = await gitAct("githubCreatePull", { repo, head, title, body, base, draft }, "Couldn't open the pull request");
    setBusy(false);
    if (!made) return;
    succeed(`Opened #${made.number}`, title.trim());
    useTabs.getState().openGit({ kind: "pull", repo, number: made.number }, `#${made.number}`);
  };
  const field = "rounded-lg border border-border bg-bg px-2.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent";
  return (
    <form className="flex max-w-2xl flex-col gap-3 p-4 text-body" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <h2 className="text-title font-semibold text-bright">New pull request</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="text-muted">From</span>
          <Select value={head} onChange={(e) => pickHead(e.target.value)} aria-label="Branch it comes from">
            {heads.map((x) => <option key={x} value={x}>{x}{x === b.current ? " (current)" : ""}</option>)}
          </Select>
        </label>
        <span className="pb-1.5 text-muted" aria-hidden>→</span>
        <label className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="text-muted">Into</span>
          <Select value={base} onChange={(e) => setBase(e.target.value)} aria-label="Branch it goes into">
            {bases.map((x) => <option key={x} value={x}>{x}</option>)}
          </Select>
        </label>
      </div>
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
      <p className="text-faint">{head || "The branch"} is pushed first, so GitHub has its newest commits.</p>
      <div>
        <Button type="submit" variant="primary" disabled={busy || !title.trim() || !base || !head || head === base}>{busy ? "Opening…" : "Open pull request"}</Button>
      </div>
    </form>
  );
}
