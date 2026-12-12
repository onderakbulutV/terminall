import { ago, fmtTok, oneLine } from "@shared/format";
import type { SessionRow } from "@shared/dashboard";
import { contextTone, dollars, modelName, sparkHeights, STATUS_TONE } from "./present";

interface Props {
  rows: SessionRow[];
  now: number;
  selected: string | null;
  onSelect(sid: string): void;
  /** Whether the app has a terminal tab with this id. */
  hasTab(id: string): boolean;
  onShowTab(id: string): void;
}

const COLUMNS = ["", "Type", "Session", "Project", "Status", "Up", "Activity 30m", "5h $", "Total $", "Out", "Ctx", "Last"];

/** The sessions: working first, then waiting for you, idle and closed. Each takes two lines: its numbers, and
 *  under them what it is doing, so that stays in view at any width. A click shows only that session's feed. */
export function SessionsTable({ rows, now, selected, onSelect, hasTab, onShowTab }: Props) {
  if (!rows.length) {
    return <p className="p-6 text-sm text-muted">No Claude Code session is open. Start one in a terminal tab (⌘T) with claude.</p>;
  }
  return (
    <table className="w-full border-separate border-spacing-0 font-mono text-xs">
      <thead className="sticky top-0 z-10 bg-panel text-left text-faint">
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col" className="border-b border-border px-2 py-1.5 font-sans font-medium whitespace-nowrap">{c}</th>
          ))}
        </tr>
      </thead>
      {rows.map((row) => (
        <Row key={row.sid} row={row} now={now} selected={row.sid === selected} onSelect={onSelect}
          where={<OpenTab row={row} hasTab={hasTab} onShowTab={onShowTab} />} />
      ))}
    </table>
  );
}

interface RowProps {
  row: SessionRow;
  now: number;
  selected: boolean;
  onSelect(sid: string): void;
  where: React.ReactNode;
}

function Row({ row, now, selected, onSelect, where }: RowProps) {
  const tone = STATUS_TONE[row.status];
  const muted = !row.live;
  return (
    <tbody
      onClick={() => onSelect(row.sid)}
      aria-selected={selected}
      className={`cursor-pointer ${selected ? "bg-accent/12" : "hover:bg-row-hover"} ${muted ? "text-faint" : "text-text"}`}
    >
      <tr>
        <Cell className={tone.className}>{tone.dot}</Cell>
        <Cell className={muted ? "" : row.agent === "codex" ? "font-semibold text-ok" : "font-semibold text-accent"}>
        {row.agent === "codex" ? "Codex" : "Claude"}
      </Cell>
        <Cell className="font-semibold" style={muted ? undefined : { color: row.color }} title={row.name}>{oneLine(row.name, 18)}</Cell>
        <Cell className={muted ? "" : "text-bright"}>{row.project || "-"}</Cell>
        <Cell>
        <span className={tone.className}>{row.status}</span>
        {row.statusSince > 0 && <span className="text-faint"> {ago(row.statusSince, now)}</span>}
      </Cell>
        <Cell>{row.live && row.started ? ago(row.started, now) : "-"}</Cell>
        <Cell><Spark counts={row.spark} color={row.color} /></Cell>
        <Cell className={row.costWindow ? "font-semibold text-warn" : "text-faint"}>{dollars(row.costWindow)}</Cell>
        <Cell className="text-warn/80">{row.agent === "claude" ? dollars(row.cost) : "-"}</Cell>
        <Cell className="text-blue">{fmtTok(row.output)}</Cell>
        <Cell className={contextTone(row.contextPercent)}>{row.contextPercent === null ? "-" : `${row.contextPercent}%`}</Cell>
        <Cell className="text-muted">{ago(row.lastTs, now)}</Cell>
      </tr>
      <tr>
        <td className="border-b border-border/60" />
        <td colSpan={COLUMNS.length - 1} className="max-w-0 truncate border-b border-border/60 px-2 pb-2 text-[11px]" title={row.doing}>
          {where}
          <span className={row.stuck ? "font-semibold text-warn" : muted ? "" : "text-muted"}>{row.doing || "-"}</span>
          {row.model && <span className="text-faint"> · {modelName(row.model)}</span>}
        </td>
      </tr>
    </tbody>
  );
}

/** For a session running in one of the app's terminals: a button that shows its tab. */
function OpenTab({ row, hasTab, onShowTab }: { row: SessionRow; hasTab(id: string): boolean; onShowTab(id: string): void }) {
  if (!row.live || !row.terminal || !hasTab(row.terminal)) return null;
  return (
    <button
      type="button"
      title="Show the terminal tab it runs in"
      onClick={(event) => {
        event.stopPropagation();          // the row's own click filters the feed
        onShowTab(row.terminal!);
      }}
      className="mr-2 cursor-pointer rounded border border-accent/40 px-1.5 font-sans text-accent hover:bg-accent/15"
    >
      Open tab ↗
    </button>
  );
}

function Cell({ children, className = "", ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={`px-2 pt-1.5 pb-0.5 whitespace-nowrap ${className}`} {...rest}>{children}</td>;
}

/** Actions per bucket over the last 30 minutes, as bars in the session's colour. */
function Spark({ counts, color }: { counts: number[]; color: string }) {
  const heights = sparkHeights(counts);
  const bar = 4, gap = 2, height = 14;
  return (
    <svg width={counts.length * (bar + gap)} height={height} aria-hidden="true">
      {heights.map((h, i) => (
        <rect key={i} x={i * (bar + gap)} y={height - Math.max(1, h * height)} width={bar} height={Math.max(1, h * height)}
          rx={1} fill={h ? color : "var(--color-border)"} />
      ))}
    </svg>
  );
}
