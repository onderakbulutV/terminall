// Timeline entries from a Claude Code or Codex session's transcripts: prompts, replies and tool calls.
import { agentShort } from "@shared/agents";
import { clip, fmtDur, oneLine } from "@shared/format";
import type { Session } from "../claude/session";
import type { ToolEvent } from "../claude/transcript";
import { entryId, makeEntry, type Entry, type EntryInit, type EntryKind } from "./entry";

export const TEXT_CHARS = 1500;   // a prompt or reply's text in an entry; the replies view has the rest

/** A prompt's full text is looked up by its time, to the millisecond. */
const msKey = (ts: number) => Math.round(ts * 1000);

function toolStatus(e: ToolEvent): string {
  if (e.error) return "failed";
  if (e.done) return `done · ${fmtDur(Math.max(0, e.done - e.ts))}`;
  return "running";
}

/** The entries of one session from `since` on. */
export function sessionEntries(s: Session, project: string, since: number): Entry[] {
  const provider = agentShort(s.agent);
  const out: Entry[] = [];
  const add = (ts: number, kind: EntryKind, title: string, extra: Partial<EntryInit> = {}) => {
    out.push(makeEntry({ id: entryId(s.sid, kind, ts, title), ts, kind, provider, session: s.name, key: s.sid,
      project, title, ...extra }));
  };

  for (const tr of s.transcripts) {
    const prompts = new Map(tr.turns.filter((t) => t.role === "user").map((t) => [msKey(t.ts), t.text]));
    for (const e of tr.events) {
      if (e.ts < since) continue;
      if (e.kind === "prompt") {
        const full = prompts.get(msKey(e.ts)) ?? e.text;
        add(e.ts, "prompt", oneLine(full, 200), { detail: clip(full, TEXT_CHARS), agent: e.agent });
        continue;
      }
      add(e.ts, e.error ? "error" : "tool", e.text ? `${e.tool}: ${e.text}` : e.tool, {
        tool: e.tool, detail: e.detail || e.path, output: e.output, status: toolStatus(e), agent: e.agent,
      });
    }
    for (const turn of tr.turns) {
      if (turn.role === "assistant" && turn.ts >= since) {
        add(turn.ts, "reply", oneLine(turn.text, 200), { detail: clip(turn.text, TEXT_CHARS), agent: tr !== s.main });
      }
    }
    if (s.agent === "codex") {                   // Codex's running calls aren't events until they return
      const listed = new Set(tr.events);
      for (const e of tr.pending.values()) {
        if (e.ts >= since && !listed.has(e)) {
          add(e.ts, "tool", `${e.tool}: ${e.text}`, { tool: e.tool, detail: e.detail || e.text, status: "running" });
        }
      }
    }
  }
  return out;
}
