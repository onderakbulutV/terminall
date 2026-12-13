// The "row" and "openNow" queries: a session's folder and terminal, and everything open, for the main process
// (the command bar, the Library's check and presets act on rows the window only knows by id).
import type { OpenNow, RowInfo } from "@shared/openNow";
import type { Session } from "../claude/session";
import { workingDirs as lsofWorkingDirs, type WorkingDirs } from "../system/processes";
import type { ShellProcess } from "../terminalLinks";

/** What these queries read besides the dashboard: the app's terminals, and how to find a shell's folder. */
export interface OpenNowContext {
  sessions: Session[];
  /** tty -> the app's terminal on it. */
  terminalOnTty?: Map<string, string>;
  shells?: ShellProcess[];
  workingDirs?: WorkingDirs;
}

function rowInfo(s: Session, terminals: Map<string, string>): RowInfo {
  return { sid: s.sid, name: s.name, agent: s.agent, cwd: s.cwd, live: s.live,
    terminal: s.live ? (terminals.get(s.tty) ?? null) : null };
}

/** One session (open or closed), or null when the dashboard doesn't list it. */
export function row(sid: string, ctx: OpenNowContext): RowInfo | null {
  const s = ctx.sessions.find((x) => x.sid === sid);
  return s ? rowInfo(s, ctx.terminalOnTty ?? new Map()) : null;
}

/** The live sessions, and the app's terminals that run none (with their shell's folder). */
export function openNow(ctx: OpenNowContext): OpenNow {
  const terminals = ctx.terminalOnTty ?? new Map<string, string>();
  const sessions = ctx.sessions.filter((s) => s.live).map((s) => rowInfo(s, terminals));
  const used = new Set(sessions.map((s) => s.terminal));
  const plain = (ctx.shells ?? []).filter((shell) => !used.has(shell.id));
  const dirs = plain.length ? (ctx.workingDirs ?? lsofWorkingDirs)(plain.map((p) => p.pid)) : new Map<number, string>();
  return { sessions, terminals: plain.map((shell) => ({ id: shell.id, cwd: dirs.get(shell.pid) ?? "" })) };
}
