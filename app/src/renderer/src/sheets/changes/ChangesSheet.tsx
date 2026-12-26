import { useEffect, useRef, useState } from "react";
import type { SheetProps } from "../registry";
import { useQuery } from "../useQuery";
import { ChangeList } from "./ChangeList";
import { changesHelp, fileIds, stepFile } from "./changesLogic";
import { DiffView } from "./DiffView";

/** The selected row's uncommitted changes and edited files (t: every open session's), and a file's diff beside
 *  them. ↑/↓ choose a file, Enter or y shows it full width and back, d or Esc closes. */
export function ChangesSheet({ args, close }: SheetProps) {
  const sid = typeof args.sid === "string" ? args.sid : null;
  const [all, setAll] = useState(false);
  const [full, setFull] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const loaded = useQuery("changes", { sid, all });
  const pane = useRef<HTMLDivElement>(null);
  const ids = loaded.state === "ready" ? fileIds(loaded.value) : [];
  const current = chosen !== null && ids.includes(chosen) ? chosen : (ids[0] ?? null);

  useEffect(() => pane.current?.focus(), [full]);
  useEffect(() => { if (pane.current) pane.current.scrollTop = 0; }, [current]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") { /* focus stays in the view */ }
    else if (e.key === "Escape" && full) setFull(false);
    else if ((e.key === "Enter" || e.key === "y") && current) setFull(!full);
    else if (e.key === "d") close();
    else if (full) return;                               // the arrows scroll the diff
    else if (e.key === "t") setAll(!all);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") setChosen(stepFile(ids, current, e.key === "ArrowDown" ? 1 : -1));
    else return;
    e.preventDefault();
  };

  const title = loaded.state === "ready" ? loaded.value.title : "Git changes · loading…";
  return (
    <div tabIndex={-1} onKeyDown={onKeyDown} className="flex h-full flex-col outline-none">
      <div className="shrink-0 border-b border-border px-4 py-1.5">
        <p className="text-body text-bright">{title}</p>
        <p className="text-body text-faint">{changesHelp(full, all)}</p>
      </div>
      {loaded.state === "error" && <p className="p-4 text-body text-err">{loaded.error}</p>}
      <div className={`grid min-h-0 flex-1 ${full ? "grid-cols-1" : "grid-cols-[minmax(16rem,1fr)_2fr]"}`}>
        {!full && loaded.state === "ready" && (
          <ChangeList view={loaded.value} chosen={current} onChoose={setChosen}
            onOpen={(id) => { setChosen(id); setFull(true); }} />
        )}
        <div ref={pane} tabIndex={-1} className="min-h-0 overflow-auto outline-none">
          {current && <DiffView id={current} />}
        </div>
      </div>
    </div>
  );
}
