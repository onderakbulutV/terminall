import { Fragment } from "react";
import { badgeOf, type ChangeView } from "@shared/changes";
import { CommentButton, LineNotes, MovedNotes, type ReviewTarget } from "../../review/LineNotes";
import { useQuery } from "../useQuery";
import { countsText, DIFF_CLASS, TONE_CLASS } from "./changesLogic";

/** One file of the list, by its id: its diff, or its contents when it has none. */
export function DiffView({ id }: { id: string }) {
  const loaded = useQuery("change", { id });
  if (loaded.state === "loading") return <p className="p-3 text-xs text-muted">Loading…</p>;
  if (loaded.state === "error") return <p className="p-3 text-xs text-muted">{loaded.error}</p>;
  return <Change key={id} change={loaded.value} />;
}

/** A file's diff (or its contents), with its name, path and counts above it; `size` is its type size. */
export function Change({ change: c, size = "text-xs", review }: { change: ChangeView; size?: string; review?: ReviewTarget }) {
  const badge = badgeOf(c.badge);
  const counts = countsText(c.adds, c.dels);
  return (
    <div className={`font-mono ${size}`}>
      <div className="border-b border-border px-3 py-2">
        <p className="font-semibold text-bright">{c.name}</p>
        <p className="text-faint">{c.path}</p>
        <p>
          <b className={TONE_CLASS[badge.tone]}>{badge.glyph} {badge.meaning}</b>
          {counts && <span className="text-ok2">   {counts.split(" ")[0]}</span>}
          {counts && <span className="text-err"> {counts.split(" ")[1]}</span>}
          {c.by && <span className="text-muted">   ● edited by {c.by}</span>}
        </p>
        {c.old && <p className="text-blue">old name: {c.old}</p>}
      </div>
      {review && <MovedNotes target={review} lines={c.lines} />}
      {c.note && <p className="px-3 py-1 text-muted">{c.note}</p>}
      <div className="py-1">
        {c.lines.map((line, i) => (
          <Fragment key={i}>
            <div className={`group flex whitespace-pre ${DIFF_CLASS[line.kind] ?? "text-text"}`}>
              {review && <CommentButton target={review} line={line} />}
              <span className="w-12 shrink-0 pr-2 text-right text-faint select-none">{line.old ?? ""}</span>
              <span className="w-12 shrink-0 pr-2 text-right text-faint select-none">{line.new ?? ""}</span>
              <span className="pr-3">{line.text || " "}</span>
            </div>
            {review && <LineNotes target={review} line={line} />}
          </Fragment>
        ))}
      </div>
      {c.more > 0 && <p className="px-3 py-1 text-faint">… {c.more} more lines</p>}
    </div>
  );
}
