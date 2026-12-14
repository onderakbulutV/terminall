import { useEffect } from "react";
import type { GitRepoRow } from "@shared/git";
import type { PullRow } from "@shared/github";
import { GIT_TAB_ID, useTabs } from "../store/tabs";
import { gitAct } from "./act";
import { CHECKS, MERGED_SHOWN, pullLine } from "./pulls";
import { useGitRound } from "./refresh";
import { SectionHeader } from "./SectionHeader";
import { useReloadable } from "./useReload";

/** How often a repository's pull requests are read again (GitHub is asked at most every 30 seconds). */
const EVERY_MS = 60_000;

/** A repository's pull requests, open ones and then the last few merged, with New pull request; until you let it use
 *  GitHub, how to. */
export function PullList({ repo }: { repo: GitRepoRow }) {
  const [loaded, reload] = useReloadable("githubPulls", { repo: repo.id }, EVERY_MS);
  const round = useGitRound((s) => s.round);
  // a change made here asks GitHub again at once (the list is read every minute otherwise)
  useEffect(() => { if (round) reload(); }, [round]);
  const allow = (allowed: boolean) => void gitAct("githubAllow", { repo: repo.id, allowed }, "Couldn't change GitHub access");

  if (loaded.state === "loading") return null;
  if (loaded.state === "error") return <p className="px-3 py-1 text-body text-err" title={loaded.error}>{loaded.error}</p>;
  const view = loaded.value;
  if (!view.allowed) {
    return (
      <div className="mx-3 mt-3 flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5 text-body">
        <p className="font-semibold text-bright">Connect this repository</p>
        <p className="text-muted">
          Your GitHub sign-in reaches all your repositories; terminALL uses it only for those you connect. Connected, you see,
          open and merge its pull requests here.
        </p>
        <button type="button" onClick={() => allow(true)} className="w-fit cursor-pointer text-accent hover:underline">
          Connect {repo.github}
        </button>
      </div>
    );
  }
  const newPull = () => useTabs.getState().openGit({ kind: "newPull", repo: repo.id }, `New pull request · ${repo.name}`);
  const merged = view.merged.slice(0, MERGED_SHOWN);
  return (
    <div>
      <SectionHeader title="Pull requests" count={view.open.length} action={{ label: "New pull request", onClick: newPull }} />
      {!view.open.length && <p className="px-3 py-1 text-body text-faint">No open pull requests.</p>}
      {view.open.map((p) => <Pull key={p.number} repo={repo} pull={p} />)}
      {merged.length > 0 && <SectionHeader title="Merged" />}
      {merged.map((p) => <Pull key={p.number} repo={repo} pull={p} />)}
      <button type="button" onClick={() => allow(false)}
        className="mx-1.5 mt-1 cursor-pointer rounded-md px-1.5 py-1 text-body text-faint hover:bg-row-hover hover:text-muted">
        Disconnect this repository
      </button>
    </div>
  );
}

function Pull({ repo, pull }: { repo: GitRepoRow; pull: PullRow }) {
  const shown = useTabs((s) => s.tabs.find((t) => t.id === GIT_TAB_ID)?.git);
  const current = shown?.kind === "pull" && shown.repo === repo.id && shown.number === pull.number;
  const open = () => useTabs.getState().openGit({ kind: "pull", repo: repo.id, number: pull.number }, `#${pull.number} · ${repo.name}`);
  const checks = CHECKS[pull.checks];
  const dot = pull.state === "merged" ? "bg-accent" : pull.checks === "failing" ? "bg-err" : pull.checks === "pending" ? "bg-warn" : "bg-ok2";
  return (
    <button type="button" onClick={open} aria-current={current ? "page" : undefined}
      title={`${pull.title}\n${pull.head} → ${pull.base}${pull.state === "open" ? `\n${checks.text}` : ""}`}
      className={`mx-1.5 flex w-[calc(100%-12px)] cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-left ${current ? "bg-accent/15" : "hover:bg-row-hover"}`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body text-text">{pull.title}</span>
        <span className="block truncate text-body text-faint">{pullLine(pull, Date.now())}</span>
      </span>
    </button>
  );
}
