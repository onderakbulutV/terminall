import { match, rank, type Ranked } from "@shared/fuzzy";
import { GROUPS, SECTIONS, type PaletteItem } from "./item";

export interface PaletteRow {
  item: PaletteItem;
  /** The letters of the label that matched. */
  positions: number[];
}

export interface PaletteBlock {
  title: string;
  rows: PaletteRow[];
}

const PER_GROUP = 8;

/** Whether a match reads as one: letters scattered over a long label score under two points each (rank doubles a label's score). */
const readsAsMatch = (query: string, r: Ranked<PaletteItem>): boolean =>
  !r.positions.length || r.score / 2 >= 2 * query.replace(/\s+/g, "").length;

/** The palette's list: the starting sections without a query, else what matches by kind, the best match's kind first.
 *  `files` were found, and put in order, for the query already. */
export function arrange(query: string, items: PaletteItem[], files: PaletteItem[] = []): PaletteBlock[] {
  if (!query.trim()) {
    return SECTIONS.map((title) => ({ title, rows: items.filter((i) => i.section === title).map((item) => ({ item, positions: [] })) }))
      .filter((b) => b.rows.length);
  }
  const blocks = GROUPS.map((title) => {
    if (title === "Files") {
      const found = files.map((item) => ({ item, match: match(query, item.label) }));
      return { title, score: (found[0]?.match?.score ?? 0) * 2, rows: found.map((f) => ({ item: f.item, positions: f.match?.positions ?? [] })) };
    }
    const ranked = rank(query, items.filter((i) => i.group === title), (i) => i.label, (i) => [i.sub, i.words ?? ""]).filter((r) => readsAsMatch(query, r));
    return { title, score: ranked[0]?.score ?? 0, rows: ranked.map(({ item, positions }) => ({ item, positions })) };
  });
  return blocks.filter((b) => b.rows.length).sort((a, b) => b.score - a.score)
    .map(({ title, rows }) => ({ title, rows: rows.slice(0, PER_GROUP) }));
}
