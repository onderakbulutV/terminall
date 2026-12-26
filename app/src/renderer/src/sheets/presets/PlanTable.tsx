import type { LaunchRow, PlanRow } from "@shared/presets";

const RESULT: Record<LaunchRow["result"], string> = { reused: "reused", opened: "opened", failed: "failed", skipped: "skipped" };
const ACTION: Record<PlanRow["action"], string> = { reuse: "reuse", open: "open new", skip: "skip" };
const TONE: Record<string, string> = { failed: "text-err", skip: "text-muted", skipped: "text-muted", opened: "text-ok", open: "text-accent" };

/** A preset's items: what opening it would do, or what it did. */
export function PlanTable({ rows }: { rows: (PlanRow | LaunchRow)[] }) {
  return (
    <ul className="flex flex-col gap-1 text-body">
      {rows.map((r) => {
        const state = "result" in r ? r.result : r.action;
        return (
          <li key={r.index} className="grid grid-cols-[5rem_6rem_1fr] gap-2 rounded border border-border px-2 py-1">
            <span className={TONE[state] ?? "text-text"}>{"result" in r ? RESULT[r.result] : ACTION[r.action]}</span>
            <span className="text-muted">{r.kindLabel}</span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-bright">{r.folder}</span>
              <span className="text-muted">{r.title ? `${r.title} · ` : ""}{r.why}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
