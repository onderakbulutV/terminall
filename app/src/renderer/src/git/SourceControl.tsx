import { useEffect, useMemo, useState } from "react";
import { badgeOf } from "@shared/changes";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { Button, IconOnlyButton } from "../components/Button";
import { BranchIcon, CheckIcon, ChevronIcon, DotsIcon } from "../components/icons";
import { Select } from "../components/Select";
import { succeed } from "../feedback/feedback";
import { TONE_CLASS } from "../sheets/changes/changesLogic";
import { Menu, MenuItem } from "../sidebar/Menu";
import { GIT_TAB_ID, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { gitAct } from "./act";
import { useBranchPicker } from "./BranchPicker";
import { GitHubConnect } from "./GitHubConnect";
import { aheadBehind, groupRepos, splitPath } from "./gitGroups";
import { PullList } from "./PullList";
import { useGitRound } from "./refresh";
import { SectionHeader } from "./SectionHeader";
import { useGitSelection } from "./selection";
import { fetchedText, messagePlaceholder, pickRepo, primaryAction, splitChanges } from "./sourceControlLogic";
import { useReloadable } from "./useReload";

/** How often the repositories are read again. */
const EVERY_MS = 4000;

/** Source control, in the side panel: the repository (with pull, push, fetch and the branch
 *  commands in its "…" menu) and its branch, one message field, one action button (Commit, or Sync Changes or
 *  Publish Branch when there is nothing to commit; more ways to commit under its arrow), then the staged changes and
 *  the rest, and the pull requests. */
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
          <RepoBar repos={repos} repo={repo} />
          <CommitArea key={`commit:${repo.id}`} repo={repo} />
          <Changes repo={repo} />
          {repo.github && <PullList key={`pulls:${repo.id}`} repo={repo} />}
        </>
      )}
    </div>
  );
}

/** A sync action's words: while it runs, when it is done, when it fails. */
const SYNC = {
  sync: { running: "Syncing…", done: "Synced", failed: "Couldn't sync" },
  pull: { running: "Pulling…", done: "Pulled", failed: "Couldn't pull" },
  push: { running: "Pushing…", done: "Pushed", failed: "Couldn't push" },
  fetch: { running: "Fetching…", done: "", failed: "Couldn't fetch" },
} as const;
type SyncWord = keyof typeof SYNC;

/** Runs a sync action and says how it went; resolves when it is done. */
async function runSync(repo: GitRepoRow, action: SyncWord): Promise<void> {
  const words = SYNC[action];
  if (await gitAct("gitSync", { repo: repo.id, action }, words.failed) && words.done) succeed(words.done, repo.name);
}

/** The repository (a picker when there are several), its "…" menu, and its branch, which opens the branch picker. */
function RepoBar({ repos, repo }: { repos: GitRepoRow[]; repo: GitRepoRow }) {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const groups = useMemo(() => groupRepos(repos, workspaces), [repos, workspaces]);
  const [menu, setMenu] = useState(false);
  const changes = (r: GitRepoRow) => r.files.length + r.more;
  const picker = () => useBranchPicker.getState().open({ id: repo.id, name: repo.name });
  const remote = repo.origin && Boolean(repo.branch);
  const act = (action: SyncWord) => { setMenu(false); void runSync(repo, action); };
  const distance = aheadBehind(repo);
  return (
    <div className="flex flex-col gap-1.5 px-3 pb-3">
      <div className="flex items-center gap-1.5">
        {repos.length > 1 ? (
          <Select aria-label="Repository" className="min-w-0 flex-1" value={repo.id} title={repo.path} onChange={(e) => useGitSelection.getState().choose(e.target.value)}>
            {groups.map((g) => (
              <optgroup key={g.key || "other"} label={g.name}>
                {g.repos.map((r) => <option key={r.id} value={r.id}>{r.name}{changes(r) ? `  (${changes(r)})` : ""}</option>)}
              </optgroup>
            ))}
          </Select>
        ) : <span className="min-w-0 flex-1 truncate text-title font-semibold text-bright" title={repo.path}>{repo.name}</span>}
        <span className="relative">
          <IconOnlyButton label="More actions" size="sm" onClick={() => setMenu((m) => !m)}><DotsIcon className="size-4" /></IconOnlyButton>
          {menu && (
            <Menu onClose={() => setMenu(false)}>
              <MenuItem disabled={!remote || !repo.upstream} onClick={() => act("pull")}>Pull{repo.behind ? ` ${repo.behind}↓` : ""}</MenuItem>
              <MenuItem disabled={!remote} onClick={() => act("push")}>{repo.upstream ? `Push${repo.ahead ? ` ${repo.ahead}↑` : ""}` : "Publish Branch"}</MenuItem>
              <MenuItem disabled={!remote || !repo.upstream} onClick={() => act("sync")}>Sync</MenuItem>
              <MenuItem disabled={!repo.origin} onClick={() => act("fetch")}>Fetch</MenuItem>
              <MenuItem onClick={() => { setMenu(false); picker(); }}>Switch or create branch…</MenuItem>
            </Menu>
          )}
        </span>
      </div>
      <button type="button" onClick={picker}
        title={`${repo.upstream ? `Tracks ${repo.upstream}. ` : ""}${repo.origin ? fetchedText(repo.fetched, Date.now()) + ". " : ""}Click to switch branch.`}
        className="flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-body text-muted hover:bg-row-hover hover:text-bright">
        <BranchIcon className="size-4 shrink-0" />
        <span className="truncate">{repo.branch ?? "detached HEAD"}</span>
        {distance && <span className="shrink-0 text-faint">{distance}</span>}
      </button>
    </div>
  );
}

/** The message field and the one action button under it: Commit (more ways to commit under its arrow), or Sync
 *  Changes or Publish Branch when there is nothing to commit. */
function CommitArea({ repo }: { repo: GitRepoRow }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [menu, setMenu] = useState(false);
  const { staged } = splitChanges(repo.files);
  const primary = primaryAction(repo, staged.length, repo.files.length + repo.more, message);
  const canSend = repo.origin && Boolean(repo.branch);

  const commit = async (then: "none" | "push" | "sync") => {
    if (primary.kind !== "commit" || !primary.enabled) return;
    setMenu(false);
    setBusy(then === "none" ? "Committing…" : then === "push" ? "Committing and pushing…" : "Committing and syncing…");
    const done = await gitAct("gitCommit", { repo: repo.id, message, all: primary.all, then },
      then === "none" ? "Couldn't commit" : then === "push" ? "Couldn't commit and push" : "Couldn't commit and sync");
    setBusy("");
    if (!done) return;
    succeed(then === "none" ? `Committed ${done.hash}` : `Committed ${done.hash} and ${then === "push" ? "pushed" : "synced"}`, message.split("\n")[0]);
    setMessage("");
  };
  const press = async () => {
    if (primary.kind === "commit") return commit("none");
    setBusy(primary.kind === "publish" ? "Publishing…" : SYNC.sync.running);
    await runSync(repo, primary.kind === "publish" ? "push" : "sync");
    setBusy("");
  };

  return (
    <div className="flex flex-col gap-2 px-3">
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} aria-label="Commit message"
        placeholder={messagePlaceholder(repo.branch)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void commit("none"); } }}
        className="resize-y rounded-lg border border-border bg-bg px-2.5 py-1.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent" />
      <div className="relative flex">
        <Button variant="primary" size="sm" title={primary.title} disabled={busy !== "" || (primary.kind === "commit" && !primary.enabled)}
          onClick={() => void press()}
          className={`min-w-0 flex-1 ${primary.kind === "commit" ? "rounded-r-none" : ""}`}>
          {primary.kind === "commit" && !busy && <CheckIcon className="size-4 shrink-0" />}
          <span className="truncate">{busy || primary.label}</span>
        </Button>
        {primary.kind === "commit" && (
          <>
            <Button variant="primary" size="sm" aria-label="More ways to commit" disabled={busy !== "" || !primary.enabled}
              onClick={() => setMenu((m) => !m)} className="rounded-l-none border-l border-bg/30 px-2">
              <ChevronIcon open className="size-3.5" />
            </Button>
            {menu && (
              <Menu onClose={() => setMenu(false)}>
                <MenuItem onClick={() => void commit("none")}>Commit</MenuItem>
                <MenuItem disabled={!canSend} onClick={() => void commit("push")}>Commit &amp; Push</MenuItem>
                <MenuItem disabled={!canSend || !repo.upstream} onClick={() => void commit("sync")}>Commit &amp; Sync</MenuItem>
              </Menu>
            )}
          </>
        )}
      </div>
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
