// The comparison of the two ways as text: a line per scenario, then what it comes to.
import { compare, share, verdict, whyAlone, type Compared, type Pair } from "./compare";

const time = (seconds: number | null): string =>
  (seconds === null ? "–" : seconds < 60 ? `${Math.round(seconds)}s` : `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`);

/** Scripted runs answer at once, so with them no time is told: they show that the machinery works, not what it saves. */
export function comparison(pairs: readonly Pair[], real: boolean): string[] {
  const row = (c: Compared, p: Pair): string => {
    const labels = [...new Set(p.side.flatMap((r) => [...r.labels, whyAlone(r)]))].filter(Boolean);
    return `${c.id.padEnd(20)} ${`${c.passed.one}/${p.one.length}`.padEnd(8)} ${`${c.passed.side}/${p.side.length}`.padEnd(8)} ${`${c.beside}/${p.side.length}`.padEnd(8)}`
      + (real ? ` ${time(c.seconds.one).padEnd(8)} ${time(c.seconds.side).padEnd(8)}` : "") + (labels.length ? ` ${labels.join("; ")}` : "");
  };
  const lines = [`${"".padEnd(20)} ${"one".padEnd(8)} ${"side".padEnd(8)} ${"beside".padEnd(8)}${real ? ` ${"one".padEnd(8)} side` : ""}`,
    ...pairs.map((p) => row(compare(p), p)), "",
    `one, side: runs that passed one step at a time and with steps side by side${real ? ", then their median time" : ""}`,
    "beside: runs in which steps really ran side by side"];
  if (!real) return lines;
  const busy = share(pairs, "busy"), { verdict: said, why } = verdict(pairs);
  return [...lines, `The coding agents worked ${busy === null ? "–" : `${Math.round(busy * 100)}%`} of the time they work one step at a time (all runs added up; tokens aren't measured)`,
    `Steps side by side: ${said}, ${why}`];
}
