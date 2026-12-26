import type { Timeline } from "@shared/timeline";

/** The row's details above its timeline, and the notes (missing history, terminals without a transcript). */
export function TimelineNotes({ timeline }: { timeline: Timeline }) {
  const m = timeline.meta;
  const facts: [string, string][] = m
    ? [["Provider", m.provider], ["Session", m.session], ["Project", m.project], ["Folder", m.folder], ["Status", m.status], ["Model", m.model]]
    : [];
  return (
    <>
      {facts.length > 0 && (
        <p className="flex flex-wrap gap-x-4 text-body">
          {facts.map(([k, v]) => (
            <span key={k}><span className="text-muted">{k} </span><span className={v ? "text-text" : "text-faint"}>{v || "unknown"}</span></span>
          ))}
        </p>
      )}
      {timeline.notes.map((n, i) => <p key={`n${i}`} className="text-body text-muted">{n}</p>)}
      {timeline.missing.map((x) => (
        <p key={x.key} className="text-body text-warn">No history for {x.provider} · {x.session}: {x.reason}</p>
      ))}
    </>
  );
}
