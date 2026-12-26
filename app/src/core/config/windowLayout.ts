// Where the dashboard's panels sit and which table columns are hidden, checked so that a hand-edited or
// broken settings file can't break the window.
import { isObject } from "../json";
import { quote, type Cleaned } from "./cleaning";

/** The dashboard is a grid of GRID_COLUMNS × GRID_ROWS cells; each panel covers a rectangle of them. */
export const GRID_COLUMNS = 12;
export const GRID_ROWS = 12;
export const MIN_WIDTH = 2;
export const MIN_HEIGHT = 2;

export const PANELS = ["sessions", "details", "files", "feed", "commits"] as const;
export type PanelId = (typeof PANELS)[number];

export interface Panel {
  id: PanelId;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_LAYOUT: readonly Panel[] = [
  { id: "sessions", x: 0, y: 0, w: 12, h: 3 },
  { id: "details", x: 0, y: 3, w: 6, h: 5 },
  { id: "files", x: 6, y: 3, w: 6, h: 5 },
  { id: "feed", x: 0, y: 8, w: 6, h: 4 },
  { id: "commits", x: 6, y: 8, w: 6, h: 4 },
];

/** Tables whose columns can be hidden, with their column ids (the Python viewmodel's, in table order). */
export const TABLE_COLUMNS = {
  sessions: ["dot", "kind", "name", "tags", "project", "status", "up", "spark", "c5", "cost", "out", "ctx", "last",
    "doing", "tty", "model"],
  files: ["t", "op", "f", "s", "d"],
  commits: ["t", "r", "m", "h", "s"],
} as const satisfies Record<string, readonly string[]>;
export type TableId = keyof typeof TABLE_COLUMNS;
export type HiddenColumns = Record<TableId, string[]>;

const TABLES = Object.keys(TABLE_COLUMNS) as TableId[];
const isTable = (name: string): name is TableId => (TABLES as string[]).includes(name);
const isPanel = (id: unknown): id is PanelId => (PANELS as readonly unknown[]).includes(id);

export const defaultLayout = (): Panel[] => DEFAULT_LAYOUT.map((p) => ({ ...p }));
export const noHiddenColumns = (): HiddenColumns => ({ sessions: [], files: [], commits: [] });
/** Cost and tokens are hidden until the overview's View menu shows them. */
export const defaultHiddenColumns = (): HiddenColumns => ({ ...noHiddenColumns(), sessions: ["c5", "cost", "out"] });

/** Panels that are known, inside the grid, at least the minimum size and not overlapping an earlier one.
 *  A panel left out is hidden; an empty list hides them all. */
export function cleanLayout(layout: unknown): Cleaned<Panel[]> {
  if (!Array.isArray(layout)) return { value: defaultLayout(), problems: ["layout is not a list — using the default layout"] };
  const placed: Panel[] = [];
  const problems: string[] = [];
  for (const item of layout) {
    const panel = toPanel(item);
    if (!panel) problems.push(`layout: ignored ${describe(item)}`);
    else if (placed.some((p) => p.id === panel.id)) problems.push(`layout: ${panel.id} is listed twice — kept the first`);
    else if (placed.some((p) => overlap(p, panel))) problems.push(`layout: ${panel.id} overlaps another panel — hidden`);
    else placed.push(panel);
  }
  return { value: placed, problems };
}

function toPanel(item: unknown): Panel | null {
  if (!isObject(item) || !isPanel(item.id)) return null;
  const [x, y, w, h] = [item.x, item.y, item.w, item.h];
  if (!isInt(x) || !isInt(y) || !isInt(w) || !isInt(h)) return null;
  const fits = x >= 0 && y >= 0 && w >= MIN_WIDTH && h >= MIN_HEIGHT && x + w <= GRID_COLUMNS && y + h <= GRID_ROWS;
  return fits ? { id: item.id, x, y, w, h } : null;
}

const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

const overlap = (a: Panel, b: Panel): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function describe(item: unknown): string {
  if (isObject(item) && typeof item.id === "string") {
    return `panel ${quote(item.id)} (unknown, or outside the ${GRID_COLUMNS}×${GRID_ROWS} grid)`;
  }
  return "an entry that isn't a panel";
}

/** Known column ids per table, in table order and once each; a table can't hide all of its columns. */
export function cleanHiddenColumns(value: unknown): Cleaned<HiddenColumns> {
  const out = noHiddenColumns();
  if (!isObject(value)) return { value: out, problems: ["hidden_columns is not an object — showing every column"] };
  const problems: string[] = [];
  for (const [table, cols] of Object.entries(value)) {
    if (!isTable(table) || !Array.isArray(cols)) {
      problems.push(`hidden_columns: ignored ${quote(table)}`);
      continue;
    }
    const known: readonly string[] = TABLE_COLUMNS[table];
    let hidden = known.filter((c) => cols.includes(c));
    if (hidden.length === known.length) {
      problems.push(`hidden_columns: ${table} can't hide every column — showing them all`);
      hidden = [];
    }
    out[table] = hidden;
  }
  return { value: out, problems };
}
