// What dictation shows for a snapshot: the bar inside the field while a recording runs, a problem above it.
// DOM-free, so it is tested in node.
import { isProblem, isRunning, START_FAILED, type VoiceProblem } from "./phases";

export interface DictationView {
  bar: boolean;
  problem: boolean;
  /** The phase while something shows, else "hidden". */
  state: string;
  level: number;
  partial: string;
  message: string;
  /** Done shows while it still listens. */
  done: boolean;
  actions: ("retry" | "dismiss")[];
}

export const PROBLEM_TITLE: Record<VoiceProblem, string> = {
  denied: "Voice input isn't allowed",
  unavailable: "Voice input isn't available",
  error: "Voice input stopped",
};

// what the bar says when there are no words yet (with reduced motion, this is how the state shows)
const BAR_LABEL: Record<string, string> = { starting: "Starting…", transcribing: "Finishing…" };

/** A microphone level as the bar takes it: a number from 0 to 1, whatever was sent. */
export function clampLevel(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** Inside the field: a bar while a recording runs, with the level (only while listening), the words heard so
 *  far, Cancel, and Done while it still listens. Above the field: a problem, with the main process's own words
 *  and two actions. Nothing once no recording runs. */
export function dictationView(s: { phase?: string; level?: unknown; partial?: string; message?: string } | null | undefined): DictationView {
  const phase = s?.phase;
  const running = isRunning(phase);
  const problem = isProblem(phase);
  const hearing = phase === "listening" || phase === "transcribing";
  return {
    bar: running,
    problem,
    state: running || problem ? phase! : "hidden",
    level: phase === "listening" ? clampLevel(s?.level) : 0,
    partial: hearing ? String(s?.partial || "") : "",
    message: problem ? String(s?.message || START_FAILED) : "",
    done: phase === "listening" || phase === "starting",
    actions: problem ? ["retry", "dismiss"] : [],
  };
}

/** The newest words heard, at most `max` characters, cut at a word with "…" in front: the bar shows the end
 *  of what is being said, as it is said. */
export function wordsTail(text: string | null | undefined, max = 48): string {
  const words = String(text || "").trim().replace(/\s+/g, " ");
  if (words.length <= max) return words;
  const tail = words.slice(words.length - max + 1);
  const space = tail.indexOf(" ");
  return "…" + (space > 0 && space < tail.length - 1 ? tail.slice(space + 1) : tail);
}

/** The bar's words: the newest heard, else what is happening ("Listening in English…"). */
export function barWords(v: DictationView, language: string): string {
  if (v.partial) return wordsTail(v.partial);
  return v.state === "listening" ? `Listening in ${language}…` : BAR_LABEL[v.state] ?? "";
}
