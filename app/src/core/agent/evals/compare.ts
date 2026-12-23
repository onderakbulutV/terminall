// One step at a time against side by side: the same scenarios, run both ways. What counts as better is fixed here,
// before any run, so a result can't choose its own yardstick.
import type { RunResult } from "./harness";

/** Real runs of each scenario in each arm, and scenarios that really ran side by side, below which nothing is concluded. */
export const ENOUGH_RUNS = 3, ENOUGH_SCENARIOS = 3;
/** Side by side is worth it when it takes at most this share of the time and passes at most this many runs fewer in all:
 *  one run more or less is chance. */
export const WORTH_TIME = 0.8, FEWER_RUNS = 1;

export interface Pair {
  id: string;
  one: RunResult[];
  side: RunResult[];
}

export interface Compared {
  id: string;
  passed: { one: number; side: number };
  /** Runs of the side by side arm in which at least two steps did run side by side. */
  beside: number;
  /** Median seconds of the runs that passed, for `side` only of those that ran side by side; null: there are none. */
  seconds: { one: number | null; side: number | null };
  /** The same, for the time the coding agents worked in all. */
  busy: { one: number | null; side: number | null };
}

export type Verdict = "too little to tell" | "worth it" | "not worth it";

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b), mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export const ranBeside = (r: RunResult): boolean => r.beside.rounds > 0;

/** Why a side by side run's steps all went one at a time ("" when some didn't). */
export function whyAlone(r: RunResult): string {
  if (ranBeside(r)) return "";
  if (!r.beside.offered) return "its supervisor sent no steps together";
  return r.beside.held.map((h) => /, because (.*?)(?:;|\. Send what is left)/.exec(h)?.[1]).find(Boolean) ?? "terminALL refused the steps given together";
}

export function compare({ id, one, side }: Pair): Compared {
  const passedOne = one.filter((r) => r.passed), passedSide = side.filter((r) => r.passed && ranBeside(r));
  return {
    id, passed: { one: passedOne.length, side: side.filter((r) => r.passed).length }, beside: side.filter(ranBeside).length,
    seconds: { one: median(passedOne.map((r) => r.seconds)), side: median(passedSide.map((r) => r.seconds)) },
    busy: { one: median(passedOne.map((r) => r.worked.busy)), side: median(passedSide.map((r) => r.worked.busy)) },
  };
}

/** The side by side arm's time as a share of the other's, over the scenarios both passed; null: there are none. */
export function share(pairs: readonly Pair[], of: "seconds" | "busy"): number | null {
  const ratios = pairs.map(compare).flatMap((c) => (c[of].one && c[of].side !== null ? [c[of].side! / c[of].one!] : []));
  return ratios.length ? Math.exp(ratios.reduce((sum, r) => sum + Math.log(r), 0) / ratios.length) : null;
}

export function verdict(pairs: readonly Pair[]): { verdict: Verdict; why: string } {
  const runs = Math.min(...pairs.flatMap((p) => [p.one.length, p.side.length]), Infinity);
  // a scenario its supervisor mostly took one step at a time says nothing about steps side by side
  const told = pairs.filter((p) => p.side.filter(ranBeside).length * 2 > p.side.length);
  if (!pairs.length || runs < ENOUGH_RUNS) return { verdict: "too little to tell", why: `fewer than ${ENOUGH_RUNS} runs of a scenario in each arm` };
  if (told.length < ENOUGH_SCENARIOS) {
    return { verdict: "too little to tell", why: `only ${told.length} of ${pairs.length} scenarios mostly ran side by side; ${ENOUGH_SCENARIOS} are needed` };
  }
  const all = (arm: "one" | "side") => pairs.flatMap((p) => p[arm]);
  const passed = (arm: "one" | "side") => all(arm).filter((r) => r.passed).length;
  const one = `${passed("one")} of ${all("one").length}`, side = `${passed("side")} of ${all("side").length}`;
  if (passed("one") - passed("side") > FEWER_RUNS) return { verdict: "not worth it", why: `it passes fewer runs: ${side} against ${one}` };
  const time = share(told, "seconds");
  if (time === null) return { verdict: "too little to tell", why: "no scenario passed both ways" };
  const took = `it takes ${Math.round(time * 100)}% of the time and passes ${side} runs against ${one}`;
  return { verdict: time <= WORTH_TIME ? "worth it" : "not worth it", why: took };
}
