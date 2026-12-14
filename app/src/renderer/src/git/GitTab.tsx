import type { DiffLine } from "@shared/changes";
import type { PullDetail } from "@shared/github";
import { Change } from "../sheets/changes/DiffView";
import { DIFF_CLASS } from "../sheets/changes/changesLogic";
import { useQuery } from "../sheets/useQuery";
import type { Tab } from "../store/tabs";
import { CHECKS, pullLine } from "./pulls";

/** How often a shown diff is read again, while the file may still be changing. */
const FILE_EVERY_MS = 3000;
/** How often a shown pull request is read again (its checks and review change on GitHub). */
const PULL_EVERY_MS = 60_000;

/** The Git tab: what the Git panel opened in the side panel, a changed file or a pull request. */
export function GitTab({ tab }: { tab: Tab }) {
  const target = tab.git;
  if (!target) return null;
  return (
    <div className="absolute inset-0 overflow-auto bg-bg">
      {target.kind === "file"
        ? <FileDiff key={`${target.repo}:${target.path}`} repo={target.repo} path={target.path} />
        : <Pull key={`${target.repo}#${target.number}`} repo={target.repo} number={target.number} />}
    </div>
  );
}

function FileDiff({ repo, path }: { repo: string; path: string }) {
  const loaded = useQuery("gitFile", { repo, path }, FILE_EVERY_MS);
  if (loaded.state === "loading") return <p className="p-4 text-body text-muted">Loading…</p>;
  if (loaded.state === "error") return <p className="p-4 text-body text-muted">{loaded.error}</p>;
  return <Change change={loaded.value} />;
}

const STATE_CLASS: Record<PullDetail["state"], string> = {
  open: "bg-ok2/15 text-ok2", merged: "bg-accent/15 text-accent", closed: "bg-err/15 text-err",
};

function Pull({ repo, number }: { repo: string; number: number }) {
  const loaded = useQuery("githubPull", { repo, number }, PULL_EVERY_MS);
  if (loaded.state === "loading") return <p className="p-4 text-body text-muted">Loading the pull request…</p>;
  if (loaded.state === "error") return <p className="p-4 text-body text-muted">{loaded.error}</p>;
  const p = loaded.value;
  return (
    <article className="text-body">
      <header className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <h2 className="text-title font-semibold text-bright">{p.title}</h2>
        <p className="flex flex-wrap items-center gap-2 text-muted">
          <span className={`rounded-full px-2 font-medium ${STATE_CLASS[p.state]}`}>{p.draft ? "draft" : p.state}</span>
          <span>{pullLine(p, Date.now())}</span>
        </p>
        <p className="font-mono text-muted">{p.head} → {p.base} <span className="text-ok2">+{p.additions}</span> <span className="text-err">−{p.deletions}</span></p>
        {p.state === "open" && (
          <p className={p.mergeable === "no" || p.blocked ? "text-warn" : "text-muted"}>
            {p.blocked || (p.mergeable === "yes" ? "Ready to merge." : p.mergeable === "no" ? "It can't be merged as it is." : "GitHub is still working out whether it can be merged.")}
          </p>
        )}
        {p.url && (
          <a href={p.url} target="_blank" rel="noreferrer" className="w-fit cursor-pointer text-accent hover:underline">Open on GitHub</a>
        )}
      </header>
      {p.checkList.length > 0 && (
        <section className="border-b border-border px-4 py-2.5">
          <h3 className="pb-1 font-semibold text-muted">Checks</h3>
          {p.checkList.map((c, i) => (
            <p key={`${c.name}-${i}`} className="flex justify-between gap-3">
              <span className="truncate text-text">{c.name}</span>
              <span className={`shrink-0 ${CHECKS[c.state].tone}`}>{c.state}</span>
            </p>
          ))}
        </section>
      )}
      {p.body.trim() && (
        <section className="border-b border-border px-4 py-2.5">
          <p className="whitespace-pre-wrap text-text">{p.body.trim()}</p>
        </section>
      )}
      {p.files.length > 0 && (
        <section className="border-b border-border px-4 py-2.5">
          <h3 className="pb-1 font-semibold text-muted">{p.files.length === 1 ? "1 file" : `${p.files.length} files`}</h3>
          {p.files.map((f) => (
            <p key={f.path} className="flex justify-between gap-3 font-mono">
              <span className="truncate text-text">{f.path}</span>
              <span className="shrink-0"><span className="text-ok2">+{f.additions}</span> <span className="text-err">−{f.deletions}</span></span>
            </p>
          ))}
        </section>
      )}
      <PullDiff repo={repo} number={number} />
    </article>
  );
}

function PullDiff({ repo, number }: { repo: string; number: number }) {
  const loaded = useQuery("githubPullDiff", { repo, number });
  if (loaded.state === "loading") return <p className="px-4 py-3 text-muted">Loading the diff…</p>;
  if (loaded.state === "error") return <p className="px-4 py-3 text-muted">{loaded.error}</p>;
  return (
    <div className="py-1 font-mono text-xs">
      <DiffLines lines={loaded.value.lines} />
      {loaded.value.more > 0 && <p className="px-3 py-1 text-faint">… {loaded.value.more} more lines</p>}
    </div>
  );
}

function DiffLines({ lines }: { lines: DiffLine[] }) {
  return lines.map((line, i) => (
    <div key={i} className={`flex whitespace-pre ${DIFF_CLASS[line.kind] ?? "text-text"}`}>
      <span className="w-12 shrink-0 pr-2 text-right text-faint select-none">{line.old ?? ""}</span>
      <span className="w-12 shrink-0 pr-2 text-right text-faint select-none">{line.new ?? ""}</span>
      <span className="pr-3">{line.text || " "}</span>
    </div>
  ));
}
