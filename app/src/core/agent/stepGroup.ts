// The rules for steps that run side by side: which may, checked before anything runs, and whether each one changed only
// the files it named. No side effects.
import type { Json } from "../json";
import type { Task } from "./protocol";

/** Steps of one decision, and those of them that may change files at the same time. */
export const MAX_GROUP = 6, MAX_WRITERS = 2;
const MAX_WRITES = 20;       // files and folders one step may name
const MAX_ID = 40;
const MAX_WRITES_TEXT = 400;  // characters of them together: they fit whole in one line of the step's prompt

export interface GroupStep {
  task: Task;
  id: string;
  /** The files and folders it may change, from the project's root ("src/api", "README.md"). */
  writes: string[];
  /** The steps whose work it needs first. */
  after: string[];
  readOnly: boolean;
}

/** One name per path, whatever its case: a Mac's disk doesn't tell "Api" from "api". */
const folded = (path: string): string => path.normalize("NFC").toLowerCase();

/** `path` is `parent` or inside it (both folded). */
const within = (path: string, parent: string): boolean => path === parent || path.startsWith(`${parent}/`);

/** A file or folder a step names, without "./" and a closing "/" or "/**"; or why it can't be one. */
export function writePath(raw: unknown): { path: string; problem: "" } | { path: ""; problem: string } {
  const refuse = (why: string) => ({ path: "" as const, problem: why });
  if (typeof raw !== "string" || !raw.trim()) return refuse("an empty path");
  const path = raw.trim().replace(/^(\.\/)+/, "").replace(/\/\*\*$/, "").replace(/\/+$/, "");
  const shown = `“${[...raw.trim()].slice(0, 80).join("")}”`;
  if (!path || path === "." || path === "**" || path === "*") return refuse(`${shown}, the whole project`);
  if (path.startsWith("/") || path.startsWith("~") || path.includes("\\")) return refuse(`${shown}, which isn't a path from the project's root`);
  if (/[*?[\]{}!]/.test(path)) return refuse(`${shown}, a pattern: name files or folders`);
  const parts = path.split("/");
  if (parts.some((p) => !p || p === "." || p === "..") || /\p{Cc}/u.test(path)) return refuse(`${shown}, which isn't a plain path`);
  if (folded(parts[0]) === ".git") return refuse(`${shown}, git's own folder`);
  return { path, problem: "" };
}

// Changed by two steps at once, these break each other also when git can merge the text.
const SHARED_FILES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml",
  "pnpm-workspace.yaml", "bun.lock", "bun.lockb", "deno.lock", "cargo.toml", "cargo.lock", "go.mod", "go.sum", "go.work",
  "go.work.sum", "pyproject.toml", "poetry.lock", "uv.lock", "pdm.lock", "pipfile", "pipfile.lock", "gemfile", "gemfile.lock",
  "composer.json", "composer.lock", "podfile", "podfile.lock", "package.swift", "package.resolved", "pubspec.yaml",
  "pubspec.lock", "mix.exs", "mix.lock", "flake.lock", "gradle.lockfile", "schema.prisma"]);
const SHARED_FOLDERS = new Set(["migrations", "migration", "generated", "__generated__"]);

export function isShared(path: string): boolean {
  const parts = folded(path).split("/");
  const name = parts[parts.length - 1];
  return SHARED_FILES.has(name) || /^requirements[\w.-]*\.txt$/.test(name) || parts.some((p) => SHARED_FOLDERS.has(p));
}

/** Two steps' files that overlap: the same file, or one inside the other's folder; "" when they are apart. */
export function overlap(a: readonly string[], b: readonly string[]): string {
  for (const x of a) {
    for (const y of b) {
      if (within(folded(x), folded(y))) return x;
      if (within(folded(y), folded(x))) return y;
    }
  }
  return "";
}

/** A step's id, files and order, as the supervisor wrote them beside its task; or why they can't be used. */
export function readStep(raw: Json, task: Task): { step: GroupStep; problem: "" } | { step: null; problem: string } {
  const refuse = (problem: string) => ({ step: null, problem });
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) || id.length > MAX_ID) {
    return refuse(`A step's id is letters, digits, "-" and "_", at most ${MAX_ID} of them (not “${[...id].slice(0, MAX_ID).join("")}”).`);
  }
  const readOnly = raw.read_only === true;
  const listed = Array.isArray(raw.writes) ? raw.writes : [];
  const writes: string[] = [];
  if (listed.length > MAX_WRITES) return refuse(`Step ${id} names more than ${MAX_WRITES} files: name their folders.`);
  for (const w of listed) {
    const { path, problem } = writePath(w);
    if (problem) return refuse(`Step ${id} may write ${problem}.`);
    if (!writes.some((x) => folded(x) === folded(path))) writes.push(path);
  }
  if (writes.join(", ").length > MAX_WRITES_TEXT) return refuse(`Step ${id} names too many files to list: name their folders.`);
  if (readOnly && writes.length) return refuse(`Step ${id} is read-only but names files it writes.`);
  const after = (Array.isArray(raw.after) ? raw.after : []).filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean);
  return { step: { task, id, writes, after: [...new Set(after)], readOnly }, problem: "" };
}

/** The steps that wait for this one or that it waits for, directly or through others: they never run beside it. */
function linked(steps: readonly GroupStep[]): (a: GroupStep, b: GroupStep) => boolean {
  const before = new Map<string, Set<string>>();
  const all = (id: string): Set<string> => {
    const known = before.get(id);
    if (known) return known;
    const out = new Set<string>();
    before.set(id, out);
    for (const x of steps.find((s) => s.id === id)?.after ?? []) {
      out.add(x);
      for (const y of all(x)) out.add(y);
    }
    return out;
  };
  return (a, b) => all(a.id).has(b.id) || all(b.id).has(a.id);
}

/** The ids in a circle of steps that wait for each other ([] when there is none). */
function circle(steps: readonly GroupStep[]): string[] {
  let left = [...steps];
  for (;;) {
    const ids = new Set(left.map((s) => s.id));
    const next = left.filter((s) => s.after.some((x) => ids.has(x)));
    if (next.length === left.length) return left.map((s) => s.id);
    left = next;
  }
}

/** Why the steps of one decision can't run as they were given ("" when they can). */
export function groupProblem(steps: readonly GroupStep[]): string {
  if (steps.length > MAX_GROUP) return `The supervisor gave ${steps.length} steps at once; ${MAX_GROUP} is the most.`;
  const ids = steps.map((s) => s.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) return `Two steps have the id ${twice}.`;
  for (const s of steps) {
    const unknown = s.after.find((x) => !ids.includes(x));
    if (unknown) return `Step ${s.id} waits for “${unknown}”, which isn't one of the steps.`;
  }
  const round = circle(steps);
  if (round.length) return `Steps ${round.join(", ")} wait for each other.`;
  const related = linked(steps);
  const writers = steps.filter((s) => !s.readOnly);
  for (const [i, a] of steps.entries()) {
    for (const b of steps.slice(i + 1)) {
      if (related(a, b)) continue;
      if (a.task.slot && a.task.slot === b.task.slot) return `Steps ${a.id} and ${b.id} both go to ${a.task.slot}, which does one step at a time.`;
      if (a.readOnly || b.readOnly) continue;
      if (a.task.project !== b.task.project) return `Steps ${a.id} and ${b.id} are in different projects; steps that run side by side work in one.`;
      const same = overlap(a.writes, b.writes);
      if (same) return `Steps ${a.id} and ${b.id} would both write ${same}. Give each file to one step, or let one wait for the other.`;
    }
  }
  for (const s of writers) {
    const beside = writers.filter((x) => x !== s && !related(s, x));
    if (!beside.length) continue;
    if (!s.writes.length) return `Step ${s.id} runs beside another step but doesn't name the files it writes.`;
    const shared = s.writes.find(isShared);
    if (shared) return `Step ${s.id} would write ${shared}, which the whole project shares, beside another step. Let the other step wait for it.`;
    if (beside.some((x) => beside.some((y) => x !== y && !related(x, y)))) return `Only ${MAX_WRITERS} steps may change files at the same time.`;
  }
  return "";
}

/** The steps that can start now, and those that wait for one of the others. */
export function firstLayer(steps: readonly GroupStep[]): { now: GroupStep[]; later: GroupStep[] } {
  return { now: steps.filter((s) => !s.after.length), later: steps.filter((s) => s.after.length) };
}

/** The paths that aren't in the files a step named, or that a whole project shares. */
export function outsideOf(paths: readonly string[], writes: readonly string[]): string[] {
  const own = writes.map(folded);
  return [...new Set(paths.filter((path) => isShared(path) || !own.some((w) => within(folded(path), w))))].sort();
}

/** What a step changed outside the files it named, or why that can't be told (`unknown`). */
export interface Scope {
  outside: string[];
  unknown: string;
}

/** `changes`: its run's summary, read from git (runChangesSummary.ts), never the worker's word. */
export function scopeOf(changes: Json, writes: readonly string[]): Scope {
  const cannot = (unknown: string): Scope => ({ outside: [], unknown });
  if (changes.state !== "complete" || !Array.isArray(changes.files)) {
    return cannot(typeof changes.reason === "string" && changes.reason ? changes.reason : "What it changed wasn't recorded.");
  }
  if (typeof changes.ambiguous === "string" && changes.ambiguous) return cannot(changes.ambiguous);
  if (changes.partial === true || Number(changes.moreFiles) > 0) return cannot("It changed more files than terminALL compares.");
  const files = changes.files as { path: string; status?: string; old?: string | null; committed?: boolean }[];
  if (changes.startHead !== changes.endHead && !files.some((f) => f.committed)) return cannot("Git couldn't list what its commits changed.");
  // a rename also takes the file away from where it was
  return { outside: outsideOf(files.flatMap((f) => [f.path, ...(f.status === "renamed" && f.old ? [f.old] : [])]), writes), unknown: "" };
}
