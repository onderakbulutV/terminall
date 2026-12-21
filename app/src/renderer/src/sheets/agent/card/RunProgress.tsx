import type { AgentCard, AgentRunChanges } from "@shared/agent";
import { cleanupLine, progressLine, runChangesText, runStatus, subAgentLine } from "../cardText";
import { LABEL, PRE } from "../ui";
import { InfoTip } from "../../../components/InfoTip";

const LOG_TONE: Record<string, string> = { asks: "text-warn", allowed: "text-ok", denied: "text-err", message: "text-text",
  steered: "text-accent" };

/** How a card's session is getting on, or a background run as it goes: what it does and writes, its answer once it
 *  is done, and what it changed. */
export function RunProgress({ card }: { card: AgentCard }) {
  const p = card.progress;
  if (!p) return null;
  if (!card.background) {
    return (
      <div className="text-body">
        <span className={LABEL}>Task progress </span><span>{progressLine(card)}</span>
        {p.last && <p className="text-muted">Latest: {p.last}</p>}
      </div>
    );
  }
  const cleanup = cleanupLine(card);
  return (
    <div className="flex flex-col gap-1 text-body">
      <p><span className={LABEL}>{card.running ? "In the background " : "Background run "}</span>{runStatus(card)}</p>
      {cleanup && <p className="text-warn">{cleanup}</p>}
      {card.runLog.length > 0 && (
        <details open={card.running}>
          <summary className="cursor-pointer text-muted">{`What it did (${card.runLog.length})`}</summary>
          <div className="mt-1 max-h-48 overflow-auto font-mono text-body">
            {card.runLog.map((x, i) => (
              <p key={i} className={LOG_TONE[x.kind] ?? "text-muted"}>{`${x.time} · ${x.kind} · ${x.text}`}</p>
            ))}
          </div>
        </details>
      )}
      {card.subAgents.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">{`Its sub-agents (${card.subAgents.length})`}</summary>
          <div className="mt-1 flex max-h-48 flex-col gap-1 overflow-auto">
            {card.subAgents.map((s) => (
              <div key={s.id}>
                <p className={s.status === "failed" ? "text-warn" : "text-text"}>{subAgentLine(s)}</p>
                {s.steps.map((step, i) => <p key={i} className="pl-4 font-mono text-muted">{step}</p>)}
              </div>
            ))}
          </div>
        </details>
      )}
      {card.answer && <><p className={LABEL}>Its answer</p><pre className={PRE}>{card.answer}</pre></>}
      {card.runChanges && <RunChanges changes={card.runChanges} />}
    </div>
  );
}

/** What the worktree showed changed between the start and the end of the run: read-only, for review. */
function RunChanges({ changes }: { changes: AgentRunChanges }) {
  const t = runChangesText(changes);
  return (
    <div className="mt-1">
      <p className={`${LABEL} flex items-center gap-1.5`}>Changes from this run
        <InfoTip text="What changed in the worktree while it ran." label="About these changes" /></p>
      {t.problem ? <p className="text-muted">{t.problem}</p> : (
        <>
          {t.mixed.length > 0 && <p className="text-warn"><strong>May include other changes. </strong>{t.mixed.join(" ")}</p>}
          {t.notes.map((n, i) => <p key={i} className="text-warn">{n}</p>)}
          {t.none && <p className="text-muted">No changes were observed.</p>}
          {t.commitsHead && <><p className="text-muted">{t.commitsHead}</p><ul className="ml-4 list-disc font-mono text-body">{t.commits.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
          {t.filesHead && <><p className="text-muted">{t.filesHead}</p><ul className="ml-4 list-disc font-mono text-body">{t.files.map((f, i) => <li key={i}>{f}</li>)}</ul></>}
        </>
      )}
    </div>
  );
}
