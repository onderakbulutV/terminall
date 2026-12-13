import { useEffect, useState } from "react";
import type { TagInfo, TagRoster as Roster, TagRosterRow } from "@shared/tags";
import { recount } from "./tagEdits";
import { TagList } from "./TagList";
import { TagRoster } from "./TagRoster";

/** The tags and the sessions, closed ones too when asked (or when the session to show is closed). */
async function loadRoster(closed: boolean, spot: string | null): Promise<{ roster: Roster; closed: boolean } | { error: string }> {
  const ask = async (includeClosed: boolean) => {
    const r = await window.terminall.queries.query("tags", { includeClosed });
    if (!r.ok) throw new Error(r.error);
    return r.result;
  };
  try {
    const roster = await ask(closed);
    if (closed || !spot || roster.rows.some((r) => r.sid === spot)) return { roster, closed };
    const all = await ask(true);
    return all.rows.some((r) => r.sid === spot) ? { roster: all, closed: true } : { roster, closed };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Settings › Tags: create, rename and delete tags, then choose which sessions have them. */
export function TagsPage({ spot }: { spot: string | null }) {
  const [closed, setClosed] = useState(false);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    void loadRoster(closed, spot).then((r) => {
      if (!current) return;
      if ("error" in r) setError(r.error);
      else {
        setRoster(r.roster);
        if (r.closed !== closed) setClosed(r.closed);
      }
    });
    return () => { current = false; };
  }, [closed, spot]);

  if (error) return <p className="text-body text-err">{error}</p>;
  if (!roster) return <p className="text-body text-muted">Loading…</p>;

  const onTags = (tags: TagInfo[], deleted?: string) => setRoster((r) => r && {
    ...r, tags, rows: deleted ? r.rows.map((row) => ({ ...row, on: row.on.filter((id) => id !== deleted) })) : r.rows,
  });
  const onRow = (row: TagRosterRow, tag: string, step: number) => setRoster((r) => r && {
    ...r, tags: recount(r.tags, tag, step), rows: r.rows.map((x) => (x.sid === row.sid ? { ...x, on: row.on } : x)),
  });
  return (
    <>
      <p className="mb-4 rounded-lg border border-accent/30 bg-accent/8 px-3 py-2 text-body text-text">
        Give each session a role, such as release, developer or reviewer, and tell your agents apart at a glance: a
        session's tags show next to its name in the Sessions table.
      </p>
      {roster.problems.map((p) => <p key={p} role="alert" className="mb-3 text-body text-warn">{p}</p>)}
      <TagList tags={roster.tags} onTags={onTags} />
      <TagRoster tags={roster.tags} rows={roster.rows} closed={closed} onClosed={setClosed} onRow={onRow} spot={spot} />
    </>
  );
}
