import { AGENTS, agentName } from "@shared/agents";
import { useEffect, useRef, useState } from "react";
import type { TagAssignment, TagInfo, TagRosterRow } from "@shared/tags";
import { inputClass, Toggle } from "./controls";
import { flipTag, saveQueue } from "./tagEdits";
import { CheckIcon } from "../components/icons";
import { InfoTip } from "../components/InfoTip";
import { warn } from "../feedback/feedback";

const TONE = { accent: "text-accent", ok: "text-ok2", bright: "text-bright" };

interface Props {
  tags: TagInfo[];
  rows: TagRosterRow[];
  closed: boolean;
  onClosed(closed: boolean): void;
  /** A row changed (`step`: +1 when `tag` was put on, -1 when taken off). */
  onRow(row: TagRosterRow, tag: string, step: number): void;
  /** The session to bring into view. */
  spot: string | null;
}

/** Who has which: every session with a toggle per tag. Each click is saved at once, one row's saves in order. */
export function TagRoster({ tags, rows, closed, onClosed, onRow, spot }: Props) {
  const [filter, setFilter] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const queues = useRef(new Map<string, (ids: string[]) => Promise<TagAssignment>>());

  const flip = async (row: TagRosterRow, tag: string) => {
    const on = flipTag(row.on, tag, tags);
    const step = on.includes(tag) ? 1 : -1;
    onRow({ ...row, on }, tag, step);
    setErrors(({ [row.sid]: _, ...rest }) => rest);
    let save = queues.current.get(row.sid);
    if (!save) {
      const { sid, owner } = row;              // the owner the list was drawn with: a replaced window is refused
      save = saveQueue((ids) => window.terminall.queries.query("tagAssign", { sid, owner, ids })
        .then((r) => (r.ok ? r.result : { on: [], error: r.error })));
      queues.current.set(row.sid, save);
    }
    const result = await save(on);
    if (!result.error) return;
    onRow(row, tag, -step);
    setErrors((e) => ({ ...e, [row.sid]: result.error }));
    if (!rows.some((r) => r.sid === row.sid)) warn(result.error);
  };

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) => {
    const text = `${r.name} ${agentName(r.agent)} ${r.project} ${r.where}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 px-1 text-title font-semibold text-bright">Who has which
        <InfoTip text="Click a tag to add or remove it. Saved right away." label="About tagging sessions" /></h3>
      <div className="my-2.5 flex flex-wrap items-center gap-3">
        <input type="search" placeholder="Find a session" aria-label="Find a session" value={filter}
          onChange={(e) => setFilter(e.target.value)} className={`${inputClass} min-w-52 flex-1`} />
        <label className="flex cursor-pointer items-center gap-2 text-body text-muted">
          <Toggle label="Closed sessions too" on={closed} onChange={onClosed} />
          Closed sessions too
        </label>
      </div>
      <div role="list" aria-label="Sessions" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-bar">
        {shown.map((row) => (
          <RosterRow key={row.sid} row={row} tags={tags} error={errors[row.sid] ?? ""} spot={row.sid === spot} onFlip={(t) => void flip(row, t)} />
        ))}
        {!rows.length && <p className="px-4 py-3 text-body text-muted">No session is open right now.</p>}
        {rows.length > 0 && !shown.length && <p className="px-4 py-3 text-body text-muted">Nothing matches “{filter.trim()}”.</p>}
      </div>
    </section>
  );
}

interface RowProps {
  row: TagRosterRow;
  tags: TagInfo[];
  error: string;
  spot: boolean;
  onFlip(tag: string): void;
}

function RosterRow({ row, tags, error, spot, onFlip }: RowProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (spot) ref.current?.scrollIntoView({ block: "center" });
  }, [spot]);
  const where = [row.project, row.where, row.live ? "" : "closed"].filter(Boolean).join(", ");
  return (
    <div ref={ref} role="listitem"
      className={`grid grid-cols-[minmax(170px,34%)_1fr] items-center gap-x-4 gap-y-1 px-4 py-2.5 ${spot ? "bg-accent/12 shadow-[inset_3px_0_0_var(--color-accent)]" : ""}`}>
      <div className="min-w-0">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className={`shrink-0 text-body font-semibold ${TONE[AGENTS[row.agent].tone]}`}>{agentName(row.agent)}</span>
          <span className={`truncate font-mono text-body font-semibold ${row.live ? "text-bright" : "text-muted"}`}>{row.name}</span>
        </div>
        <div className="mt-0.5 truncate text-body text-muted">{where}</div>
        {!row.durable && <div className="mt-0.5 text-body text-faint">Its tags last until terminALL closes.</div>}
        {error && <div role="alert" className="mt-1 text-body text-err">{error}</div>}
      </div>
      <div role="group" aria-label={`Tags of ${row.name}`} className="flex flex-wrap justify-end gap-1.5">
        {!tags.length && <span className="text-body text-faint">Add a tag above first</span>}
        {tags.map((tag) => {
          const on = row.on.includes(tag.id);
          return (
            <button key={tag.id} type="button" aria-pressed={on} onClick={() => onFlip(tag.id)}
              title={on ? `Take “${tag.name}” off ${row.name}` : `Put “${tag.name}” on ${row.name}`}
              className={`tag-toggle tag-tone-${tag.tone}`}>
              {on && <CheckIcon className="size-3.5" />}
              {tag.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
