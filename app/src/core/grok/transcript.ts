// A Grok session's messages as the dashboard shows any session: prompts, replies, tool calls and the files they change.
// Grok writes no time beside a message, only in each prompt (to the minute) and at each turn's end: a message read as it
// is written gets the time it was seen, and an older one a time between its prompt and its turn's end.
import { clip, oneLine, shortPath } from "@shared/format";
import { arr, obj, str, type Json } from "../json";
import { DETAIL_CHARS } from "../claude/records";
import { Transcript, type TranscriptOptions } from "../claude/transcript";
import type { GrokMessage, GrokStore, GrokTurn } from "./store";

const EDITS = new Set(["StrReplace", "Write", "Delete", "EditNotebook"]);
const OUTPUT_CHARS = 2000;
const QUERY = /<user_query>\n?([\s\S]*?)\n?<\/user_query>/;
const STAMP = /<timestamp>\w+, (\w+ \d+, \d+), (\d+:\d+ [AP]M) \(UTC([+-]\d+(?::\d+)?)?\)<\/timestamp>/;

/** The time a prompt says it was sent at, to the minute; 0 when it doesn't. */
export function promptTime(text: string): number {
  const m = STAMP.exec(text);
  if (!m) return 0;
  const [, date, time, zone = "+0"] = m;
  const [hours, minutes = "00"] = zone.slice(1).split(":");
  const at = Date.parse(`${date} ${time} GMT${zone[0]}${hours.padStart(2, "0")}${minutes}`);
  return Number.isFinite(at) ? at / 1000 : 0;
}

const partsOf = (content: unknown): Json[] => (typeof content === "string" ? [{ type: "text", text: content }] : arr(content).map(obj));
const textOf = (parts: Json[]): string => parts.filter((p) => p.type === "text").map((p) => str(p.text)).join("\n");

export class GrokTranscript extends Transcript {
  /** A turn runs now: its prompt has no end yet. */
  busy = false;
  busySince = 0;
  private stamp = "";
  private row = 0;
  private readonly seen = new Set<string>();
  private prompts = 0;
  private answered = false;                 // the last message ends a turn: a reply that calls no tool

  constructor(private readonly id: string, private readonly settings: TranscriptOptions) {
    super(id, settings);
  }

  /** Its turn is over, though its records don't say so. */
  rest(): void {
    this.busy = false;
    this.pending.clear();
  }

  /** Reads what was added since the last time. */
  refresh(store: GrokStore, now: number): void {
    const stamp = store.stamp(this.id);
    if (stamp === this.stamp) return;
    const live = this.stamp !== "";         // read before: what is new now was written since
    this.stamp = stamp;
    const turns = store.turns(this.id);
    for (const t of turns) this.msgs.set(t.id, { ts: t.ended, cost: 0, output: t.output, total: t.total, model: t.model });
    this.model = store.model(this.id) || turns.at(-1)?.model || this.model;
    const fresh = store.messages(this.id, this.row).filter((m) => !this.seen.has(m.key));
    const times = live ? fresh.map(() => now) : this.times(fresh, turns, now);
    fresh.forEach((m, i) => this.take(m, times[i]));
    this.busy = this.prompts > turns.length && !this.answered;
    if (!this.busy) this.pending.clear();   // the turn was stopped: nothing still runs
    this.lastTs = Math.max(this.lastTs, turns.at(-1)?.ended ?? 0);
    if (this.settings.trim !== false) {
      if (this.events.length > 1500) this.events = this.events.slice(-1000);
      if (this.turns.length > 60) this.turns = this.turns.slice(-40);
      if (this.edits.length > 200) this.edits = this.edits.slice(-200);
    }
  }

  /** When each message of a session read for the first time was written, as well as that can be told. */
  private times(messages: GrokMessage[], turns: GrokTurn[], now: number): number[] {
    const out = messages.map(() => 0);
    const starts = messages.flatMap((m, i) => (m.role === "user" && QUERY.test(textOf(partsOf(m.content))) ? [i] : []));
    starts.forEach((at, turn) => {
      const next = starts[turn + 1] ?? messages.length;
      const end = turns[turn]?.ended ?? now;
      const sent = promptTime(textOf(partsOf(messages[at].content)));
      // the prompt says only the minute: it can't be after the turn's end
      const start = Math.min(sent || end, end);
      for (let i = at; i < next; i++) out[i] = start + ((end - start) * (i - at)) / Math.max(1, next - at);
    });
    return out;
  }

  private take(m: GrokMessage, ts: number): void {
    this.row = Math.max(this.row, m.row);
    this.seen.add(m.key);
    const parts = partsOf(m.content);
    if (m.role === "user") this.prompt(textOf(parts), ts);
    else if (m.role === "assistant") this.reply(parts, ts);
    else if (m.role === "tool") for (const p of parts) this.result(p, ts);
    else return;
    if (ts) this.lastTs = Math.max(this.lastTs, ts);
    this.records += 1;
  }

  private prompt(text: string, ts: number): void {
    const asked = QUERY.exec(text)?.[1].trim();
    if (!asked) return;                     // what Grok adds of its own: the folder, the rules
    this.prompts += 1;
    this.answered = false;
    this.busySince = ts;
    this.lastKind = "user";
    this.lastPrompt = asked;
    this.events.push({ ts, tool: "prompt", text: oneLine(asked, 160), agent: false, path: "", kind: "prompt", done: 0, error: false, detail: "", output: "" });
    this.turns.push({ ts, role: "user", text: asked });
  }

  private reply(parts: Json[], ts: number): void {
    const said = textOf(parts).trim();
    if (said) {
      this.lastKind = "text";
      const last = this.turns.at(-1);
      if (last?.role === "assistant") Object.assign(last, { text: `${last.text}\n\n${said}`, ts });
      else this.turns.push({ ts, role: "assistant", text: said });
    }
    const calls = parts.filter((p) => p.type === "tool-call");
    for (const call of calls) this.call(call, ts);
    this.answered = Boolean(said) && !calls.length;
  }

  private call(call: Json, ts: number): void {
    const tool = str(call.toolName) || "Tool", args = obj(call.args);
    const path = str(args.path) || str(args.target_notebook);
    const what = str(args.command) || (path && shortPath(path, this.settings.home)) || str(args.pattern) || str(args.glob_pattern) || str(args.query)
      || str(args.url) || str(args.description);
    const event = { ts, tool, text: oneLine(what, 120), agent: false, path, kind: "tool" as const, done: 0, error: false,
      detail: clip(str(args.command) || JSON.stringify(args), DETAIL_CHARS), output: "" };
    this.events.push(event);
    this.pending.set(str(call.toolCallId), event);
    this.lastKind = "tool";
    const folder = str(args.working_directory);
    if (folder) this.dirs.set(folder, ts);
    if (path && EDITS.has(tool)) this.edits.push({ ts, path, tool });
  }

  private result(part: Json, ts: number): void {
    const id = str(part.toolCallId), event = this.pending.get(id);
    if (!event) return;
    this.pending.delete(id);
    event.done = ts;
    const said = typeof part.result === "string" ? part.result : JSON.stringify(part.result ?? "");
    const code = /^exit: (-?\d+)/.exec(said)?.[1];
    event.error = code !== undefined ? code !== "0" : part.isError === true || /^Error\b/.test(said);
    if (event.error) event.output = clip(said, OUTPUT_CHARS, true);
  }
}
