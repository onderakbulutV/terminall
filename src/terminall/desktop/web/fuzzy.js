// Fuzzy matching for the command palette, without any DOM. A query matches a text when its
// characters appear in it in order; matches at the start of words and in a row score higher, so
// "acapi" finds "acme-api" before "a-cappella-api". Tested with node (tests/js/fuzzy.test.mjs).

const SEPARATORS = " -_./:·()[]";

/** {score, positions} when every character of `query` appears in `text` in order, else null.
 *  Positions are the indexes in `text` that matched, for highlighting. */
export function match(query, text) {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();
  // the best of: each place the first character occurs, then greedy from there
  let best = null;
  for (let start = t.indexOf(q[0]); start >= 0; start = t.indexOf(q[0], start + 1)) {
    const positions = [];
    let i = start;
    for (const ch of q) {
      const at = t.indexOf(ch, i);
      if (at < 0) { positions.length = 0; break; }
      positions.push(at);
      i = at + 1;
    }
    if (positions.length !== q.length) break;          // later starts can only find fewer characters
    const score = scorePositions(t, positions);
    if (!best || score > best.score) best = { score, positions };
  }
  return best;
}

function scorePositions(t, positions) {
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

/** Items ranked for `query`, best first, each as {item, score, positions} for its label. `fields`
 *  names the text the query is matched against: the label weighs more than the others. Without a
 *  query, items keep their order. */
export function rank(query, items, label = (x) => x.label, others = (x) => [x.sub || ""], limit = 50) {
  const out = [];
  items.forEach((item, order) => {
    const onLabel = match(query, label(item));
    let score = onLabel ? onLabel.score * 2 : null;
    if (score === null) {
      const other = others(item).map((text) => match(query, text)).filter(Boolean);
      if (!other.length) return;
      score = Math.max(...other.map((m) => m.score));
    }
    out.push({ item, score, positions: onLabel ? onLabel.positions : [], order });
  });
  out.sort((a, b) => b.score - a.score || a.order - b.order);
  return out.slice(0, limit);
}
