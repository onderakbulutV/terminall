import { useMemo, useState } from "react";
import { badgeOf } from "@shared/changes";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { BranchIcon, ChevronIcon } from "../components/icons";
import { aheadBehind, branchText, groupRepos, isOpen, splitPath } from "../git/gitGroups";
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
