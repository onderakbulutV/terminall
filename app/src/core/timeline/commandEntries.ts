// Timeline entries from the commands the zsh integration recorded.
import { clip, fmtDur, oneLine, shortPath } from "@shared/format";
import { literal, makeEntry, type Entry } from "./entry";
import { findTerminal, TERM_PREFIX, type ShellCommand, type TimelineSource } from "./source";

export const COMMAND_CHARS = 20000;   // a recorded command's text in an entry

function commandStatus(c: ShellCommand, running: boolean, now: number): string {
  if (c.status !== null) return `Exit ${c.status} · ${fmtDur(Math.max(0, (c.finished || c.started) - c.started))}`;
  if (running) return `running · ${fmtDur(Math.max(0, now - c.started))}`;
  return "Exit status unknown";
}

/** The newest command number of each shell. */
function latestSeq(commands: ShellCommand[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const c of commands) latest.set(c.shell.id, Math.max(c.seq, latest.get(c.shell.id) ?? 0));
  return latest;
}

/** One entry per recorded command. A command belongs to a terminal row only while its shell is verified to
 *  be open in that row; otherwise it shows in the all-sessions timeline. */
export function commandEntries(source: TimelineSource, key: string | null, since: number): Entry[] {
  const latest = latestSeq(source.shellCommands);
  const out: Entry[] = [];
  for (const c of source.shellCommands) {
    if (c.started < since) continue;
    const tty = source.shellLive.get(c.shell.id);
    const row = tty ? findTerminal(source, TERM_PREFIX + tty) : undefined;
    const rowKey = row ? TERM_PREFIX + tty : `zsh:${c.shell.id}`;
    if (key && rowKey !== key) continue;
    const typed = c.flags !== "u";
    const text = literal(c.text);
    let detail = typed ? clip(text, COMMAND_CHARS) : "";
    if (c.flags === "t") detail += "\n… (cut to its first 16,384 characters when it was recorded)";
    out.push(makeEntry({
      id: `zsh|${c.shell.id}|${c.seq}`, ts: c.started, kind: "terminal", provider: "Terminal",
      session: row ? `⌨ ${row.label}` : `⌨ zsh · ${c.shell.tty || "no tty"}`, key: rowKey,
      project: source.shellProjects.get(c.cwd) ?? "",
      title: typed ? oneLine(text, 200) : "(zsh didn't pass the command text)", detail,
      status: commandStatus(c, Boolean(tty) && c.seq === latest.get(c.shell.id), source.now),
      folder: literal(shortPath(c.cwd, source.home)), failed: Boolean(c.status),
    }));
  }
  return out;
}
