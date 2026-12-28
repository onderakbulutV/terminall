import { AGENTS, agentShort } from "@shared/agents";
import type { ReactNode } from "react";
import { ago, fmtTok, oneLine } from "@shared/format";
import type { SessionRow } from "@shared/dashboard";
import { TagChip } from "../components/TagChip";
import { useWidth } from "../components/useWidth";
import type { AlertLimits } from "../settings/values";
import { firstLineColumns, shownColumns, type SessionColumn } from "./columns";
import { contextTone, dollars, modelName, sparkHeights, STATUS_TONE } from "./present";
import { idleLabel, type SessionGroups } from "./sessionGroups";
import { ChevronIcon, OpenIcon, StatusIcon } from "../components/icons";

interface Props {
  groups: SessionGroups;
  idleOpen: boolean;
  onToggleIdle(): void;
  now: number;
  selected: string | null;
  onSelect(sid: string): void;
  /** Whether the app has a terminal tab with this id. */
  hasTab(id: string): boolean;
  onShowTab(id: string): void;
  /** Columns hidden in Settings › Columns. */
  hidden: readonly string[];
  /** The page's root font size in px, which the columns' widths follow. */
  rem: number;
  /** Where context usage turns yellow and red (Settings › Alerts). */
  limits: AlertLimits;
  /** A session's colour as it reads on the theme. */
  tint(color: string): string;
}

/** The sessions: waiting for you, then working; the idle ones behind a line that says how many; then the closed. Each takes two lines: its numbers, and
 *  under them what it is doing, so that stays in view at any width. A narrow table leaves out the columns that
 *  matter least (columns.ts). A click selects the session (again: none). */
export function SessionsTable({ groups, idleOpen, onToggleIdle, now, selected, onSelect, hasTab, onShowTab, hidden, rem, limits, tint }: Props) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { active, idle, closed } = groups;
  const rows = [...active, ...idle, ...closed];
  const shown = shownColumns(hidden, rows);
  const columns = firstLineColumns(shown, width / rem);
  const list = (some: SessionRow[]) => some.map((row) => (
    <Row key={row.sid} row={row} selected={row.sid === selected} onSelect={onSelect} span={columns.length}
      cells={columns.map(([id]) => <Cell key={id} {...cell(id, row, now, limits, tint)} />)}
      line={<SecondLine row={row} shown={shown} where={<OpenTab row={row} hasTab={hasTab} onShowTab={onShowTab} />} />} />
  ));
  return (
    <div ref={box}>
      {!rows.length && (
        <p className="p-6 text-body text-muted">
          No session is open. In the sidebar, choose + beside a workspace to start Claude Code or Codex.
        </p>
      )}
      {rows.length > 0 && (
        <table className="w-full border-separate border-spacing-0 font-mono text-body">
          <thead className="sticky top-0 z-10 bg-panel text-left text-faint">
            <tr>
              {columns.map(([id, label]) => (
                <th key={id} scope="col" className="border-b border-border px-2 py-1.5 font-sans font-medium whitespace-nowrap">{label}</th>
              ))}
            </tr>
          </thead>
          {!active.length && (
            <tbody><tr><td colSpan={columns.length} className="border-b border-border/60 px-3 py-3 font-sans text-muted">Nothing is working or waiting for you.</td></tr></tbody>
          )}
          {list(active)}
          {idle.length > 0 && <IdleLine n={idle.length} open={idleOpen} toggle={onToggleIdle} span={columns.length} />}
          {idleOpen && list(idle)}
          {list(closed)}
        </table>
      )}
    </div>
  );
}

function IdleLine({ n, open, toggle, span }: { n: number; open: boolean; toggle(): void; span: number }) {
  return (
    <tbody>
      <tr>
        <td colSpan={span} className="border-b border-border/60 p-0">
          <button type="button" onClick={toggle} aria-expanded={open}
            className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left font-sans text-body text-muted hover:bg-row-hover hover:text-bright">
            <ChevronIcon open={open} className="size-3.5 shrink-0" />{idleLabel(n)}
          </button>
        </td>
      </tr>
    </tbody>
  );
}

interface RowProps {
  row: SessionRow;
  selected: boolean;
  onSelect(sid: string): void;
  span: number;
  cells: ReactNode[];
  line: ReactNode;
}

function Row({ row, selected, onSelect, span, cells, line }: RowProps) {
  return (
    <tbody
      onClick={() => onSelect(row.sid)}
      aria-selected={selected}
      className={`cursor-pointer ${selected ? "bg-accent/12" : "hover:bg-row-hover"} ${row.live ? "text-text" : "text-faint"}`}
    >
      <tr>{cells}</tr>
      <tr>
        {span > 1 && <td className="border-b border-border/60" />}
        <td colSpan={Math.max(1, span - 1)} className="max-w-0 truncate border-b border-border/60 px-2 pb-2 text-body" title={row.doing}>
          {line}
        </td>
      </tr>
    </tbody>
  );
}

/** What it is doing and its model, under its numbers (each can be hidden in Settings › Columns). */
function SecondLine({ row, shown, where }: { row: SessionRow; shown: Set<SessionColumn>; where: ReactNode }) {
  const doing = shown.has("doing");
  return (
    <>
      {where}
      {doing && <span className={row.stuck ? "font-semibold text-warn" : row.live ? "text-muted" : ""}>{row.doing || "-"}</span>}
      {shown.has("model") && row.model && <span className="text-faint">{doing ? " · " : ""}{modelName(row.model)}</span>}
    </>
  );
}

type CellProps = React.TdHTMLAttributes<HTMLTableCellElement>;

const KIND_TONE = { accent: "font-semibold text-accent", ok: "font-semibold text-ok", bright: "font-semibold text-bright" };

/** One cell of a row by its column id. */
function cell(id: SessionColumn, row: SessionRow, now: number, limits: AlertLimits, tint: (c: string) => string): CellProps {
  const tone = STATUS_TONE[row.status];
  const muted = !row.live;
  switch (id) {
    case "dot": return { className: tone.className, children: <StatusIcon status={row.status} /> };
    case "kind": return {
      className: muted ? "" : KIND_TONE[AGENTS[row.agent].tone],
      children: agentShort(row.agent),
    };
    case "name": return {
      className: "font-semibold", style: muted ? undefined : { color: tint(row.color) }, title: row.name, children: oneLine(row.name, 18),
    };
    case "tags": return { className: muted ? "opacity-55" : "", children: row.tags.map((t) => <TagChip key={t.id} tag={t} />) };
    case "project": return { className: muted ? "" : "text-bright", children: row.project || "-" };
    case "status": return { children: <>
      <span className={tone.className}>{row.status}</span>
      {row.statusSince > 0 && <span className="text-faint"> {ago(row.statusSince, now)}</span>}
    </> };
    case "up": return { children: row.live && row.started ? ago(row.started, now) : "-" };
    case "spark": return { children: <Spark counts={row.spark} color={tint(row.color)} /> };
    case "c5": return { className: row.costWindow ? "font-semibold text-warn" : "text-faint", children: dollars(row.costWindow) };
    case "cost": return { className: "text-warn/80", children: AGENTS[row.agent].priced ? dollars(row.cost) : "-" };
    case "out": return { className: "text-blue", children: fmtTok(row.output) };
    case "ctx": return {
      className: contextTone(row.contextPercent, limits), children: row.contextPercent === null ? "-" : `${row.contextPercent}%`,
    };
    case "last": return { className: "text-muted", children: ago(row.lastTs, now) };
    default: return {};
  }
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
      Open tab <OpenIcon className="inline size-3" />
    </button>
  );
}

function Cell({ children, className = "", ...rest }: CellProps) {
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
