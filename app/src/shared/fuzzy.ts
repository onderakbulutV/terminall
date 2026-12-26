// Fuzzy matching for the lists that are searched (the command palette, files, branches, the Library), without any DOM. A query matches a text when its characters appear in
// it in order; matches at the start of words and in a row score higher, so "acapi" finds "acme-api" before
// "a-cappella-api".

const SEPARATORS = " -_./:·()[]";

export interface Match {
  score: number;
  /** The indexes in the text that matched, for highlighting. */
  positions: number[];
}

/** A match when every character of `query` appears in `text` in order, else null. */
export function match(query: string, text: string): Match | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();
  // the best of: each place the first character occurs, then greedy from there
  let best: Match | null = null;
  for (let start = t.indexOf(q[0]); start >= 0; start = t.indexOf(q[0], start + 1)) {
    const positions: number[] = [];
    let i = start;
    for (const ch of q) {
      const at = t.indexOf(ch, i);
      if (at < 0) {
        positions.length = 0;
        break;
      }
      positions.push(at);
      i = at + 1;
    }
    if (positions.length !== q.length) break;          // later starts can only find fewer characters
    const score = scorePositions(t, positions);
    if (!best || score > best.score) best = { score, positions };
  }
  return best;
}

function scorePositions(t: string, positions: number[]): number {
  let score = 0;
  positions.forEach((p, n) => {
    score += 1;
    if (p === 0 || SEPARATORS.includes(t[p - 1])) score += 6;      // start of a word
    if (n > 0 && positions[n - 1] === p - 1) score += 4;           // right after the previous match
  });
  score -= positions[positions.length - 1] - positions[0] - positions.length + 1;   // gaps cost
  if (positions[0] === 0) score += 3;
  return score - t.length / 100;                                    // shorter texts win ties
}

export interface Ranked<T> {
  item: T;
  score: number;
  positions: number[];
  order: number;
}

/** How well `query` matches a text other than the label: only when it has each of its words whole, as letters picked
 *  from a long sentence match almost anything. */
function matchWords(query: string, text: string): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w)) ? words.join("").length : null;
}

/** Items ranked for `query`, best first. The label weighs more than the other texts. Without a query, items keep
 *  their order. */
export function rank<T>(
  query: string,
  items: T[],
  label: (item: T) => string,
  others: (item: T) => string[] = () => [],
  limit = 50,
): Ranked<T>[] {
  const out: Ranked<T>[] = [];
  items.forEach((item, order) => {
    const onLabel = match(query, label(item));
    let score = onLabel ? onLabel.score * 2 : null;
    if (score === null) {
      const other = others(item).map((text) => matchWords(query, text)).filter((n): n is number => n !== null);
      if (!other.length) return;
      score = Math.max(...other);
    }
    out.push({ item, score, positions: onLabel ? onLabel.positions : [], order });
  });
  out.sort((a, b) => b.score - a.score || a.order - b.order);
  return out.slice(0, limit);
}
