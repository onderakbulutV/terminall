import { useEffect, useMemo, useState } from "react";
import { badgeOf } from "@shared/changes";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { Button, IconOnlyButton } from "../components/Button";
import { BranchIcon, DotsIcon } from "../components/icons";
import { Select } from "../components/Select";
import { succeed } from "../feedback/feedback";
import { TONE_CLASS } from "../sheets/changes/changesLogic";
import { Menu, MenuItem } from "../sidebar/Menu";
import { useQuery } from "../sheets/useQuery";
import { GIT_TAB_ID, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { gitAct } from "./act";
import { GitHubConnect } from "./GitHubConnect";
import { aheadBehind, groupRepos, splitPath } from "./gitGroups";
import { PullList } from "./PullList";
import { useGitRound } from "./refresh";
import { SectionHeader } from "./SectionHeader";
import { useGitSelection } from "./selection";
import { branchChoices, commitPlan, NEW_BRANCH, pickRepo, splitChanges, syncAction, type SyncKind } from "./sourceControlLogic";
import { useReloadable } from "./useReload";

/** How often the repositories are read again. */
const EVERY_MS = 4000;

/** Source control, in the sidebar or as a tab (which can go to the side panel): GitHub's connection, one repository
 *  at a time with its branch, pull and push, the commit message and its staged and unstaged changes, then its pull
 *  requests. */
export function SourceControl() {
  const [loaded, reload] = useReloadable("gitRepos", {}, EVERY_MS);
  const round = useGitRound((s) => s.round);
  useEffect(() => { if (round) reload(); }, [round]);
  const chosen = useGitSelection((s) => s.repo);
  const repos = loaded.state === "ready" ? loaded.value.repos : [];
  const repo = pickRepo(repos, chosen);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3">
      <GitHubConnect />
      {loaded.state === "loading" && <p className="px-3 text-body text-muted">Reading your repositories…</p>}
      {loaded.state === "error" && <p className="px-3 text-body text-err">{loaded.error}</p>}
      {loaded.state === "ready" && !repo && (
        <p className="px-3 text-body text-muted">No repositories yet. Add a workspace whose folder is a Git repository, or holds some.</p>
      )}
      {repo && (
        <>
          <RepoPicker repos={repos} repo={repo} />
          <BranchRow key={`${repo.id}:${repo.branch}`} repo={repo} />
          <CommitBox key={`commit:${repo.id}`} repo={repo} />
          <Changes repo={repo} />
          {repo.github && <PullList key={`pulls:${repo.id}`} repo={repo} />}
        </>
      )}
    </div>
  );
}

function RepoPicker({ repos, repo }: { repos: GitRepoRow[]; repo: GitRepoRow }) {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const groups = useMemo(() => groupRepos(repos, workspaces), [repos, workspaces]);
  const changes = (r: GitRepoRow) => r.files.length + r.more;
  return (
    <div className="px-3 pb-2">
      <Select aria-label="Repository" className="w-full" value={repo.id} title={repo.path} onChange={(e) => useGitSelection.getState().choose(e.target.value)}>
        {groups.map((g) => (
          <optgroup key={g.key || "other"} label={g.name}>
            {g.repos.map((r) => <option key={r.id} value={r.id}>{r.name}{changes(r) ? `  (${changes(r)})` : ""}</option>)}
          </optgroup>
        ))}
      </Select>
    </div>
  );
}

/** What a sync action is called while it runs, after it succeeds, and when it fails. */
const SYNC_WORDS: Record<SyncKind, { running: string; done: string; failed: string; git: "fetch" | "pull" | "push" }> = {
  publish: { running: "Publishing…", done: "Published the branch", failed: "Couldn't publish the branch", git: "push" },
  push: { running: "Pushing…", done: "Pushed", failed: "Couldn't push", git: "push" },
  pull: { running: "Pulling…", done: "Pulled", failed: "Couldn't pull", git: "pull" },
  fetch: { running: "Fetching…", done: "", failed: "Couldn't fetch", git: "fetch" },
};

/** The branch picker (switch, or create a new branch from here), then the one sync action the branch needs now
 *  (publish, pull, push or fetch) with when it last fetched, and every sync action in its menu. */
function BranchRow({ repo }: { repo: GitRepoRow }) {
  const loaded = useQuery("gitBranches", { repo: repo.id });
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [menu, setMenu] = useState(false);
  const sync = syncAction(repo, Date.now());
  const distance = aheadBehind(repo);

  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    await work();
    setBusy("");
  };
  const choose = (value: string) => {
    if (value === NEW_BRANCH) { setNaming(true); return; }
    if (value !== repo.branch) void run("switch", () => gitAct("gitBranch", { repo: repo.id, branch: value, create: false }, `Couldn't switch to ${value}`));
  };
  const create = () => void run("create", async () => {
    if (await gitAct("gitBranch", { repo: repo.id, branch: name.trim(), create: true }, "Couldn't create the branch")) { setNaming(false); setName(""); }
  });
  const syncAct = (kind: SyncKind) => {
    setMenu(false);
    const words = SYNC_WORDS[kind];
    void run(kind, async () => {
      if (await gitAct("gitSync", { repo: repo.id, action: words.git }, words.failed) && words.done) succeed(words.done);
    });
  };

  return (
    <div className="flex flex-col gap-2 border-b border-border px-3 pb-3">
      {naming ? (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="New branch name" aria-label="New branch name"
            onKeyDown={(e) => { if (e.key === "Escape") setNaming(false); }}
            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-bg px-2.5 text-body text-bright outline-none focus:border-accent" />
          <Button type="submit" size="sm" variant="primary" disabled={!name.trim() || busy !== ""}>Create</Button>
          <Button size="sm" variant="ghost" onClick={() => setNaming(false)}>Cancel</Button>
        </form>
      ) : (
        <div className="flex items-center gap-2">
          <BranchIcon className="size-4 shrink-0 text-muted" />
          <Select aria-label="Branch" className="flex-1" value={repo.branch ?? ""} disabled={busy !== ""} onChange={(e) => choose(e.target.value)}
            title={repo.upstream ? `Tracks ${repo.upstream}${distance ? ` (${distance}, as of the last fetch)` : ""}` : "Not on a remote yet"}>
            {!repo.branch && <option value="">detached HEAD</option>}
            {loaded.state === "ready" ? (
              <>
                <optgroup label="Local">
                  {branchChoices(loaded.value).filter((c) => c.group === "Local").map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </optgroup>
                {loaded.value.remote.length > 0 && (
                  <optgroup label="On origin">
                    {branchChoices(loaded.value).filter((c) => c.group === "On origin").map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </optgroup>
                )}
              </>
            ) : repo.branch && <option value={repo.branch}>{repo.branch}</option>}
            <option value={NEW_BRANCH}>New branch…</option>
          </Select>
        </div>
      )}
      {sync.kind ? (
        <div className="flex items-center gap-2">
          <Button size="sm" className="min-w-0 flex-1" disabled={busy !== ""} onClick={() => sync.kind && syncAct(sync.kind)}>
            <span className="truncate">{busy && busy in SYNC_WORDS ? SYNC_WORDS[busy as SyncKind].running : sync.label}</span>
          </Button>
          <span className="relative">
            <IconOnlyButton label="More: fetch, pull or push" size="sm" disabled={busy !== ""} onClick={() => setMenu((m) => !m)}>
              <DotsIcon className="size-4" />
            </IconOnlyButton>
            {menu && (
              <Menu onClose={() => setMenu(false)}>
                <MenuItem onClick={() => syncAct("fetch")}>Fetch</MenuItem>
                <MenuItem disabled={!repo.upstream} onClick={() => syncAct("pull")}>Pull{repo.behind ? ` ↓${repo.behind}` : ""}</MenuItem>
                {repo.upstream
                  ? <MenuItem onClick={() => syncAct("push")}>Push{repo.ahead ? ` ↑${repo.ahead}` : ""}</MenuItem>
                  : <MenuItem onClick={() => syncAct("publish")}>Publish branch</MenuItem>}
              </Menu>
            )}
          </span>
        </div>
      ) : null}
      <p className="text-body text-faint" title={repo.upstream ? `Tracks ${repo.upstream}${distance ? ` (${distance})` : ""}` : undefined}>{sync.note}</p>
    </div>
  );
}

/** The commit message (a summary and an optional description), and Commit or Commit & Push. */
function CommitBox({ repo }: { repo: GitRepoRow }) {
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const { staged } = splitChanges(repo.files);
  const plan = commitPlan(repo.branch, staged.length, repo.files.length + repo.more);
  const commit = async (push: boolean) => {
    setBusy(true);
    const done = await gitAct("gitCommit", { repo: repo.id, summary, description, all: plan.all, push },
      push ? "Couldn't commit and push" : "Couldn't commit");
    setBusy(false);
    if (!done) return;
    succeed(push ? `Committed and pushed ${done.hash}` : `Committed ${done.hash}`, summary.trim());
    setSummary("");
    setDescription("");
  };
  const ready = plan.ready && summary.trim() !== "" && !busy;
  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
      <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Summary (required)" aria-label="Commit summary"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) void commit(false); }}
        className="h-8 rounded-lg border border-border bg-bg px-2.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent" />
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" aria-label="Commit description" rows={2}
        className="resize-y rounded-lg border border-border bg-bg px-2.5 py-1.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent" />
      <Button variant="primary" size="sm" className="w-full" disabled={!ready} onClick={() => void commit(false)}
        title={plan.all && plan.ready ? "Nothing is staged: this commits every change" : undefined}>
        <span className="truncate">{busy ? "Committing…" : plan.label}</span>
      </Button>
      <Button size="sm" className="w-full" disabled={!ready || !repo.branch || !repo.origin} onClick={() => void commit(true)}
        title={repo.upstream ? `Commits, then pushes to ${repo.upstream}` : "Commits, then publishes the branch to origin"}>
        Commit & Push
      </Button>
    </div>
  );
}

/** The staged changes and the rest, each file with a button to move it across and its diff a click away. */
function Changes({ repo }: { repo: GitRepoRow }) {
  const { staged, changes } = splitChanges(repo.files);
  const move = (files: GitFileRow[], stage: boolean) =>
    void gitAct("gitStage", { repo: repo.id, files: files.map((f) => f.path), staged: stage }, stage ? "Couldn't stage" : "Couldn't unstage");
  return (
    <div>
      {staged.length > 0 && (
        <>
          <SectionHeader title="Staged changes" count={staged.length} action={{ label: "Unstage all", onClick: () => move(staged, false) }} />
          {staged.map((f) => <FileRow key={`s:${f.path}`} repo={repo} file={f} action="−" label="Unstage" onAction={() => move([f], false)} />)}
        </>
      )}
      <SectionHeader title="Changes" count={changes.length + repo.more} action={changes.length ? { label: "Stage all", onClick: () => move(changes, true) } : undefined} />
      {!changes.length && !staged.length && <p className="px-3 py-1 text-body text-faint">No uncommitted changes.</p>}
      {changes.map((f) => <FileRow key={`c:${f.path}`} repo={repo} file={f} action="+" label="Stage" onAction={() => move([f], true)} />)}
      {repo.more > 0 && <p className="px-3 py-1 text-body text-faint">{repo.more} more not listed</p>}
    </div>
  );
}

function FileRow({ repo, file, action, label, onAction }: { repo: GitRepoRow; file: GitFileRow; action: string; label: string; onAction(): void }) {
  const shown = useTabs((s) => s.tabs.find((t) => t.id === GIT_TAB_ID)?.git);
  const current = shown?.kind === "file" && shown.repo === repo.id && shown.path === file.path;
  const badge = badgeOf(file.badge);
  const [name, folder] = splitPath(file.path);
  const open = () => useTabs.getState().openGit({ kind: "file", repo: repo.id, path: file.path }, `${name} · ${repo.name}`);
  return (
    <div className={`group mx-1.5 flex items-center gap-1 rounded-md pr-1 ${current ? "bg-accent/15" : "hover:bg-row-hover"}`}>
      <button type="button" onClick={open} aria-current={current ? "page" : undefined} title={`${file.path}\n${badge.meaning}`}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 pl-1.5 text-left">
        <span className={`w-4 shrink-0 text-center font-mono text-body font-semibold ${TONE_CLASS[badge.tone]}`}>{badge.glyph}</span>
        <span className="min-w-0 flex-1 truncate text-body">
          <span className="text-text">{name}</span>
          {folder && <span className="text-faint">  {folder}</span>}
        </span>
        {file.adds && file.adds !== "-" && <span className="shrink-0 font-mono text-body text-ok2">+{file.adds}</span>}
        {file.dels && file.dels !== "-" && file.dels !== "0" && <span className="shrink-0 font-mono text-body text-err">−{file.dels}</span>}
      </button>
      <button type="button" onClick={onAction} aria-label={`${label} ${file.path}`} title={label}
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded font-mono text-body text-muted opacity-0 group-hover:opacity-100 hover:bg-bg hover:text-bright focus-visible:opacity-100">
        {action}
      </button>
    </div>
  );
}
