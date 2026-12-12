// Which Codex sessions are open, and which rollout (thread) each one is writing.
//
// Codex runs as a `codex` process in a terminal, but its rollout files are written by a shared background
// server that keeps them open even after the terminal's codex quits. So a session is "open" while its `codex`
// process runs, and the process is linked to its thread by, in order:
// 1. a thread id on its command line (`codex resume <id>`),
// 2. the thread title Codex prints in its footer,
// 3. the only process in that folder: the thread attached most recently since it started.
// When two processes share a folder and the footer doesn't tell them apart, the row is shown without thread
// data rather than with a guess.
import { basename } from "node:path";
import type { TtyProcess } from "../system/processes";
import { splitLines } from "./lines";
import { sameDir } from "./paths";

export const THREAD_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const ROLLOUT_ID = new RegExp(`rollout-[0-9T-]+-(${THREAD_ID.source})`);
const ATTACH_SLACK = 5;      // seconds: a thread attached just before its process's start time still counts

export interface CodexProcess {
  pid: number;
  tty: string;
  started: number;
  args: string;
  cwd: string;
}

export interface Thread {
  id: string;
  path: string;
  cwd: string;
  attached: number;          // when a codex process last opened it, else its last activity
  name: string;
}

/** How a process was linked to its thread: its command line, its footer, or being the only codex there. */
export type MatchRule = "id" | "title" | "folder";
/** The rules that link a process to its thread for sure; "folder" is a likely guess. */
export const VERIFIED: ReadonlySet<MatchRule> = new Set(["id", "title"]);

export interface Matches {
  threads: Map<number, string>;   // pid -> thread id
  how: Map<number, MatchRule>;    // pid -> the rule that linked it
}

/** The codex processes running in terminals, one per tty (its lowest pid). */
export function codexProcesses(table: Map<string, TtyProcess[]>, now: number): CodexProcess[] {
  const found: CodexProcess[] = [];
  for (const [tty, procs] of table) {
    const codex = procs.filter((p) => p.name === "codex" && !p.args.includes("app-server"));
    if (!codex.length) continue;
    const p = codex.reduce((a, b) => (b.pid < a.pid ? b : a));
    found.push({ pid: p.pid, tty, started: now - p.sec, args: p.args, cwd: "" });
  }
  return found;
}

/** The thread id in a rollout's file name; "" when it has none. */
export function threadId(path: string): string {
  return ROLLOUT_ID.exec(basename(path))?.[1] ?? "";
}

/** The thread title in Codex's footer ("model effort · folder · title"), or "". */
export function footerTitle(screen: string, cwd: string, home: string): string {
  const lines = splitLines(screen).map((l) => l.trim()).filter(Boolean).slice(-6).reverse();
  for (const line of lines) {
    const parts = line.split(" · ").map((p) => p.trim());
    for (let at = 1; at < parts.length - 1; at++) {
      if (showsDir(parts[at], cwd, home)) return parts.slice(at + 1).join(" · ");
    }
  }
  return "";
}

/** Is `shown` how Codex prints the folder `cwd`? It writes ~ for home and shortens long paths with … */
function showsDir(shown: string, cwd: string, home: string): boolean {
  const full = expandHome(shown, home);
  if (full === cwd || sameDir(full, cwd)) return true;
  const cut = full.indexOf("…");
  if (cut < 0) return false;
  const head = full.slice(0, cut);
  const tail = full.slice(cut + 1);
  return Boolean(cwd) && cwd.startsWith(head) && cwd.endsWith(tail) && [...head].length + [...tail].length > 1;
}

function expandHome(path: string, home: string): string {
  if (path === "~" || path.startsWith("~/")) return home + path.slice(1);
  return path;
}

/** pid -> thread id, for the processes whose thread can be told, and the rule that linked each. */
export function match(procs: CodexProcess[], threads: Thread[], footers: Map<string, string>): Matches {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const out: Matches = { threads: new Map(), how: new Map() };
  const taken = new Set<string>();
  for (const p of procs) {                                     // 1. `codex resume <id>`
    const id = THREAD_ID.exec(p.args)?.[0];
    if (id && byId.has(id)) {
      out.threads.set(p.pid, id);
      out.how.set(p.pid, "id");
      taken.add(id);
    }
  }
  const rest = procs.filter((p) => !out.threads.has(p.pid));
  for (const p of rest) {
    const candidates = threads.filter((t) => !taken.has(t.id) && sameDir(t.cwd, p.cwd) && t.attached >= p.started - ATTACH_SLACK);
    const title = footers.get(p.tty) ?? "";
    const named = candidates.filter((t) => title && t.name === title);
    let pick: Thread;
    if (named.length === 1) {                                  // 2. the title in the footer
      pick = named[0];
      out.how.set(p.pid, "title");
    } else if (candidates.length && rest.filter((q) => sameDir(q.cwd, p.cwd)).length === 1) {
      pick = candidates.reduce((a, b) => (b.attached > a.attached ? b : a));   // 3. the only codex in this folder
      out.how.set(p.pid, "folder");
    } else {
      continue;
    }
    out.threads.set(p.pid, pick.id);
    taken.add(pick.id);
  }
  return out;
}
