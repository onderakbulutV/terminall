import { useEffect, useMemo, useState } from "react";
import { badgeOf } from "@shared/changes";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import type { PullRow } from "@shared/github";
import { fail } from "../feedback/feedback";
import { BranchIcon, ChevronIcon } from "../components/icons";
import { aheadBehind, branchText, groupRepos, isOpen, splitPath } from "../git/gitGroups";
import { CHECKS, MERGED_SHOWN, pullLine } from "../git/pulls";
import { useGitRound } from "../git/refresh";
import { useReloadable } from "../git/useReload";
import { TONE_CLASS } from "../sheets/changes/changesLogic";
import { useQuery } from "../sheets/useQuery";
import { GIT_TAB_ID, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { PanelHeader } from "./PanelHeader";

/** How often the panel reads the repositories again. */
const EVERY_MS = 4000;

/** The Git panel: the repositories of your workspaces and sessions, each with its branch and uncommitted changes. A
 *  change opens its diff in the Git tab, in the side panel. */
export function GitPanel() {
  const loaded = useQuery("gitRepos", {}, EVERY_MS);
  const workspaces = useWorkspaces((s) => s.workspaces);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const repos = loaded.state === "ready" ? loaded.value.repos : [];
  const groups = useMemo(() => groupRepos(repos, workspaces), [repos, workspaces]);
  const toggle = (repo: GitRepoRow) => setToggled((t) => new Map(t).set(repo.id, !isOpen(repo, t)));

  return (
    <>
      <PanelHeader title="Git" />
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {loaded.state === "loading" && <p className="px-2 text-body text-muted">Reading your repositories…</p>}
        {loaded.state === "error" && <p className="px-2 text-body text-err">{loaded.error}</p>}
        {loaded.state === "ready" && !repos.length && (
          <p className="px-2 text-body text-muted">
            No repositories yet. Add a workspace whose folder is a Git repository, or holds some.
          </p>
        )}
        {repos.some((r) => r.github) && <GitHubLine />}
        {groups.map((group) => (
          <section key={group.key || "other"} className="mb-2">
            <h3 className="px-2 pt-1.5 pb-1 text-body font-semibold text-muted">{group.name}</h3>
            {group.repos.map((repo) => (
              <Repo key={repo.id} repo={repo} open={isOpen(repo, toggled)} onToggle={() => toggle(repo)} />
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function Repo({ repo, open, onToggle }: { repo: GitRepoRow; open: boolean; onToggle(): void }) {
  const distance = aheadBehind(repo);
  const changes = repo.files.length + repo.more;
  return (
    <div className="mb-0.5">
      <button type="button" onClick={onToggle} aria-expanded={open} title={`${repo.path}${repo.upstream ? `\nTracks ${repo.upstream}` : ""}`}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 pl-1.5 text-left hover:bg-row-hover">
        <ChevronIcon open={open} className="size-3.5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-title font-semibold text-bright">{repo.name}</span>
          <span className="flex items-center gap-1 text-body text-muted">
            <BranchIcon className="size-3.5 shrink-0" />
            <span className="truncate">{branchText(repo)}</span>
            {distance && <span className="shrink-0 text-faint">{distance}</span>}
          </span>
        </span>
        {changes > 0 && <span className="shrink-0 rounded-full bg-row-hover px-2 text-body text-text">{changes}</span>}
      </button>
      {open && (
        <div className="pb-1 pl-5">
          {!repo.files.length && <p className="px-2 py-1 text-body text-faint">No uncommitted changes.</p>}
          {repo.files.map((file) => <File key={file.path} repo={repo} file={file} />)}
          {repo.more > 0 && <p className="px-2 py-1 text-body text-faint">{repo.more} more not listed</p>}
          {repo.github && <Pulls repo={repo} />}
        </div>
      )}
    </div>
  );
}

function File({ repo, file }: { repo: GitRepoRow; file: GitFileRow }) {
  const shown = useTabs((s) => s.tabs.find((t) => t.id === GIT_TAB_ID)?.git);
  const current = shown?.kind === "file" && shown.repo === repo.id && shown.path === file.path;
  const badge = badgeOf(file.badge);
  const [name, folder] = splitPath(file.path);
  const open = () => useTabs.getState().openGit({ kind: "file", repo: repo.id, path: file.path }, `${name} · ${repo.name}`);
  return (
    <button type="button" onClick={open} aria-current={current ? "page" : undefined} title={`${file.path}\n${badge.meaning}`}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left ${current ? "bg-accent/15" : "hover:bg-row-hover"}`}>
      <span className={`w-5 shrink-0 text-center font-mono text-body font-semibold ${TONE_CLASS[badge.tone]}`}>{badge.glyph}</span>
      <span className="min-w-0 flex-1 truncate text-body">
        <span className="text-text">{name}</span>
        {folder && <span className="text-faint">  {folder}</span>}
      </span>
      {file.adds && file.adds !== "-" && <span className="shrink-0 font-mono text-body text-ok2">+{file.adds}</span>}
      {file.dels && file.dels !== "-" && file.dels !== "0" && <span className="shrink-0 font-mono text-body text-err">−{file.dels}</span>}
    </button>
  );
}

/** How often a repository's pull requests are read again (GitHub is asked at most every 30 seconds). */
const PULLS_EVERY_MS = 60_000;

/** GitHub CLI's sign-in, above the repositories: who it is signed in as, or what to do. */
function GitHubLine() {
  const loaded = useQuery("githubStatus", {}, 60_000);
  if (loaded.state !== "ready") return null;
  const s = loaded.value;
  return (
    <p className="mx-2 mb-2 rounded-md bg-row-hover/60 px-2.5 py-1.5 text-body text-muted" title={s.problem || undefined}>
      {s.account ? <>GitHub: signed in as <span className="text-text">{s.account}</span></> : s.problem}
    </p>
  );
}

/** A repository's pull requests: open ones, then the last few merged; or, until you allow it, how to. */
function Pulls({ repo }: { repo: GitRepoRow }) {
  const [loaded, reload] = useReloadable("githubPulls", { repo: repo.id }, PULLS_EVERY_MS);
  const round = useGitRound((s) => s.round);
  // a merge made here asks GitHub again at once (the list is read every minute otherwise)
  useEffect(() => { if (round) reload(); }, [round]);
  const allow = async (allowed: boolean) => {
    const reply = await window.terminall.queries.query("githubAllow", { repo: repo.id, allowed });
    if (!reply.ok) fail(reply.error, "Couldn't change GitHub access");
    reload();
  };
  if (loaded.state === "loading") return null;
  if (loaded.state === "error") return <p className="px-2 pt-1.5 text-body text-err" title={loaded.error}>{loaded.error}</p>;
  const view = loaded.value;
  if (!view.allowed) {
    return (
      <button type="button" onClick={() => void allow(true)} title={`Let terminALL use your GitHub CLI sign-in for ${repo.github}`}
        className="mt-1 w-full cursor-pointer rounded-md px-2 py-1 text-left text-body text-accent hover:bg-row-hover">
        Show pull requests from GitHub…
      </button>
    );
  }
  const merged = view.merged.slice(0, MERGED_SHOWN);
  return (
    <div className="mt-1.5">
      <h4 className="px-2 pb-0.5 text-body font-semibold text-muted">Pull requests</h4>
      {!view.open.length && <p className="px-2 py-1 text-body text-faint">No open pull requests.</p>}
      {view.open.map((p) => <Pull key={p.number} repo={repo} pull={p} />)}
      {merged.length > 0 && <h4 className="px-2 pt-1.5 pb-0.5 text-body font-semibold text-muted">Merged</h4>}
      {merged.map((p) => <Pull key={p.number} repo={repo} pull={p} />)}
      <button type="button" onClick={() => void allow(false)}
        className="mt-0.5 cursor-pointer rounded-md px-2 py-1 text-body text-faint hover:bg-row-hover hover:text-muted">
        Stop using GitHub here
      </button>
    </div>
  );
}

function Pull({ repo, pull }: { repo: GitRepoRow; pull: PullRow }) {
  const shown = useTabs((s) => s.tabs.find((t) => t.id === GIT_TAB_ID)?.git);
  const current = shown?.kind === "pull" && shown.repo === repo.id && shown.number === pull.number;
  const open = () => useTabs.getState().openGit({ kind: "pull", repo: repo.id, number: pull.number }, `#${pull.number} · ${repo.name}`);
  const checks = CHECKS[pull.checks];
  return (
    <button type="button" onClick={open} aria-current={current ? "page" : undefined}
      title={`${pull.title}\n${pull.head} → ${pull.base}${pull.state === "open" ? `\n${checks.text}` : ""}`}
      className={`flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-left ${current ? "bg-accent/15" : "hover:bg-row-hover"}`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${pull.state === "merged" ? "bg-accent" : pull.checks === "failing" ? "bg-err" : pull.checks === "pending" ? "bg-warn" : "bg-ok2"}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body text-text">{pull.title}</span>
        <span className="block truncate text-body text-faint">{pullLine(pull, Date.now())}</span>
      </span>
    </button>
  );
}
