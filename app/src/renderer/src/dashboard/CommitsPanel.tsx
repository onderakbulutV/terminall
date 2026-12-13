import type { CommitRow } from "@shared/dashboard";
import { ago, oneLine } from "@shared/format";
import { COMMITS_TITLE, freshCommit, NO_COMMITS } from "./recentPresent";
import { ClaudeMark } from "../components/ProviderMark";
import { ArrowUpIcon } from "../components/icons";

const COLUMNS = ["When", "Repo", "Message", "Commit", "Session"];

/** Recent commits in the repositories the sessions work in, newest first. */
export function CommitsPanel({ commits, now }: { commits: CommitRow[]; now: number }) {
  return (
    <section aria-label="Recent commits" className="flex min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1.5 text-xs font-medium text-bright">
        {COMMITS_TITLE}
        <span className="flex items-center gap-1 font-normal text-muted"><ClaudeMark className="size-3" />Claude</span>
        <span className="flex items-center gap-0.5 font-normal text-muted"><ArrowUpIcon className="size-3" />not pushed</span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {commits.length ? (
          <table className="w-full border-separate border-spacing-0 font-mono text-xs">
            <thead className="sticky top-0 bg-panel text-left text-faint">
              <tr>{COLUMNS.map((c) => <th key={c} scope="col" className="border-b border-border px-2 py-1 font-sans font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {commits.map((c) => <Commit key={`${c.repo}:${c.hash}`} c={c} fresh={freshCommit(c.ts, now)} now={now} />)}
            </tbody>
          </table>
        ) : (
          <p className="px-3 py-2 text-xs text-muted">{NO_COMMITS}</p>
        )}
      </div>
    </section>
  );
}

function Commit({ c, fresh, now }: { c: CommitRow; fresh: boolean; now: number }) {
  return (
    <tr className="hover:bg-row-hover">
      <td className={`px-2 py-0.5 whitespace-nowrap ${fresh ? "font-semibold text-ok" : "text-muted"}`}>{ago(c.ts, now)}</td>
      <td className="px-2 py-0.5 whitespace-nowrap text-blue">{oneLine(c.repo, 16)}</td>
      <td className="w-full max-w-0 truncate px-2 py-0.5" title={c.subject}>
        {c.claude && <ClaudeMark className="mr-1 inline size-3 align-[-2px]" />}
        <span className={fresh ? "font-semibold text-text" : "text-text"}>{oneLine(c.subject, 200)}</span>
        {c.tags.map((t) => <span key={t} className="font-semibold text-ok">  {t}</span>)}
      </td>
      <td className="px-2 py-0.5 whitespace-nowrap">
        <b className="text-orange">{c.unpushed ? "↑" : " "}</b>
        <span className="text-warn">{c.hash.slice(0, 7)}</span>
      </td>
      <td className="px-2 py-0.5 whitespace-nowrap text-muted">{oneLine(c.owner || "-", 16)}</td>
    </tr>
  );
}
