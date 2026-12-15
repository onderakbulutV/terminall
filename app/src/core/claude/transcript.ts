// Incremental parser for Claude Code transcripts (~/.claude/projects/<project>/<session>.jsonl): each update
// reads only the lines appended since the last one.
import { eachNewLine, READ_CHUNK, type ReadTail } from "../files";
import { clip, oneLine, parseTs } from "@shared/format";
import { arr, isObject, obj, parseLine, str, type Json } from "../json";
import { messageCost, type PriceTable } from "./pricing";
import { contextTokens, extractDirs, resultText, toolDetail, toolSummary, unwrapPastes } from "./records";

export const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const OUTPUT_CHARS = 2000; // the end of a failed tool's output (successful output isn't kept)

/** Lines worth parsing contain one of these; the rest (snapshots, API requests…) are skipped unread. */
const WANTED = ['"type":"assistant"', '"type":"user"', '"type":"ai-title"', '"type":"last-prompt"', '"subtype":"compact_boundary"'];
const SKIPPED_HEADS = ['"type":"api-request', '"type":"file-history'];

export interface ToolEvent {
  ts: number;
  tool: string;          // the tool's name, or "prompt"
  text: string;          // one line about it
  agent: boolean;        // from a subagent's transcript
  path: string;          // the file it edits or reads, if any
  kind: "tool" | "prompt";
  done: number;          // when its result arrived (0: still running)
  error: boolean;
  detail: string;        // the full input, for the timeline
  output: string;        // the end of the output, kept only when the tool failed
}

export interface MessageRecord {
  ts: number;
  cost: number;
  output: number;
  total: number;
  model: string;
}

export interface Turn {
  ts: number;
  role: "user" | "assistant";
  text: string;
}

export interface TranscriptOptions {
  home: string;
  prices?: PriceTable;
  /** Keep only recent events, turns and edits (the dashboard); off to count a long day in full. */
  trim?: boolean;
}

export class Transcript {
  offset = 0;
  msgs = new Map<string, MessageRecord>();
  title = "";
  lastPrompt = "";
  model = "";
  cwd = "";
  lastTs = 0;
  events: ToolEvent[] = [];
  edits: { ts: number; path: string; tool: string }[] = [];
  pending = new Map<string, ToolEvent>();
  dirs = new Map<string, number>();        // a folder a tool touched -> when
  lastKind: "" | "tool" | "text" | "user" = "";
  turns: Turn[] = [];
  /** When the agent thought before a step, and for how long (its thoughts themselves aren't written down). */
  thoughts: { ts: number; seconds: number }[] = [];
  private lastInput = 0;                   // when the agent last got something to work on: a prompt or a tool's result
  lastStop = "";                           // stop_reason of the latest assistant message
  lastInterrupt = 0;                       // when a turn was last interrupted
  desc = "";                               // a subagent's description (from its .meta.json)
  context = 0;                             // tokens in the context window at the latest reply
  contextPeak = 0;                         // the largest context seen (a compaction reports its size)
  linesSeen = 0;
  records = 0;                             // user and assistant messages read as expected
  bad = 0;                                 // user and assistant lines that couldn't be read (format check)

  constructor(
    readonly path: string,
    private readonly options: TranscriptOptions,
  ) {}

  /** A subagent's transcript is still running unless its last reply ended the turn, or it went quiet. */
  agentRunning(now: number, stale = 900): boolean {
    return Boolean(this.lastTs) && this.lastStop !== "end_turn" && now - this.lastTs < stale;
  }

  /** Reads what was appended since the last update. */
  update(read: ReadTail, isAgent = false): void {
    let tail = read(this.path, this.offset, READ_CHUNK);
    if (!tail) return;
    if (tail.size < this.offset) {             // the file shrank: it was rewritten, so start again
      this.reset();
      tail = read(this.path, 0, READ_CHUNK);
      if (!tail) return;
    }
    this.offset = eachNewLine(read, this.path, this.offset, tail, (line) => {
      this.linesSeen += 1;
      this.readLine(line, isAgent);
    });
    if (this.options.trim !== false) this.trim();
  }

  private reset(): void {
    Object.assign(this, new Transcript(this.path, this.options));
  }

  private trim(): void {
    if (this.events.length > 1500) this.events = this.events.slice(-1000);
    if (this.turns.length > 60) this.turns = this.turns.slice(-40);
    if (this.edits.length > 200) this.edits = this.edits.slice(-200);
    if (this.thoughts.length > 200) this.thoughts = this.thoughts.slice(-150);
  }

  private readLine(raw: Buffer, isAgent: boolean): void {
    if (!WANTED.some((w) => raw.includes(w))) return;
    const head = raw.subarray(0, 400);
    if (SKIPPED_HEADS.some((h) => head.includes(h))) return;
    const record = parseLine(raw.toString("utf8"));
    if (!isObject(record)) {
      this.bad += 1;                          // it looked like a message but isn't valid JSON
      return;
    }
    const type = str(record.type);
    if (type === "ai-title") this.title = str(record.aiTitle) || this.title;
    else if (type === "last-prompt") this.lastPrompt = str(record.lastPrompt) || this.lastPrompt;
    else if (type === "system") this.readSystem(record);
    else this.readMessage(type, record, isAgent);
  }

  private readSystem(record: Json): void {
    if (record.subtype !== "compact_boundary") return;
    this.contextPeak = Math.max(this.contextPeak, Number(obj(record.compactMetadata).preTokens) || 0);
    this.context = 0;                        // unknown until the next reply reports it
  }

  private readMessage(type: string, record: Json, isAgent: boolean): void {
    const ts = parseTs(record.timestamp);
    if (ts) this.lastTs = Math.max(this.lastTs, ts);
    if (str(record.cwd)) this.cwd = str(record.cwd);
    if (type === "assistant" || type === "user") {
      if (wellFormed(type, record.message)) this.records += 1;
      else this.bad += 1;
    }
    const message = obj(record.message);
    if (type === "assistant") this.readAssistant(message, record, ts, isAgent);
    else if (type === "user") this.readUser(message, record, ts, isAgent);
  }

  private readAssistant(message: Json, record: Json, ts: number, isAgent: boolean): void {
    const content = arr(message.content);
    if (str(message.stop_reason)) this.lastStop = str(message.stop_reason);
    else if (content.some((b) => obj(b).type === "tool_use")) this.lastStop = "tool_use";
    const model = str(message.model);
    if (model && model !== "<synthetic>") {
      this.model = model;
      const id = str(message.id) || str(record.uuid);
      const { cost, output, total } = messageCost(message, this.options.prices);
      const before = this.msgs.get(id);
      this.msgs.set(id, { ts: before ? before.ts : ts, cost, output, total, model });
      const context = contextTokens(obj(message.usage));
      if (context) {
        this.context = context;
        this.contextPeak = Math.max(this.contextPeak, context);
      }
    }
    for (const block of content.map(obj)) {
      if (block.type === "tool_use") this.readToolUse(block, ts, isAgent);
      else if (block.type === "text" && str(block.text).trim()) this.addAssistantText(str(block.text).trim(), ts);
      else if (block.type === "thinking" && !isAgent && ts) this.thoughts.push({ ts, seconds: this.lastInput ? Math.max(0, Math.round(ts - this.lastInput)) : 0 });
    }
  }

  private readToolUse(block: Json, ts: number, isAgent: boolean): void {
    const name = str(block.name) || "?";
    const input = obj(block.input);
    const file = str(input.file_path) || str(input.notebook_path);
    const event: ToolEvent = {
      ts, tool: name, text: oneLine(toolSummary(name, input, this.options.home), 120), agent: isAgent, path: file,
      kind: "tool", done: 0, error: false, detail: toolDetail(name, input), output: "",
    };
    this.events.push(event);
    this.pending.set(str(block.id), event);
    for (const dir of extractDirs(input)) this.dirs.set(dir, ts);
    if (this.dirs.size > 400) {
      const oldest = [...this.dirs].sort((a, b) => a[1] - b[1]).slice(0, 100);
      for (const [dir] of oldest) this.dirs.delete(dir);
    }
    this.lastKind = "tool";
    if (EDIT_TOOLS.has(name) && file) this.edits.push({ ts, path: file, tool: name });
  }

  private addAssistantText(text: string, ts: number): void {
    this.lastKind = "text";
    const last = this.turns[this.turns.length - 1];
    if (last && last.role === "assistant") {
      last.text += "\n\n" + text;
      last.ts = ts;
    } else {
      this.turns.push({ ts, role: "assistant", text });
    }
  }

  private readUser(message: Json, record: Json, ts: number, isAgent: boolean): void {
    const content = message.content;
    let prompt: string | null = null;
    if (Array.isArray(content)) {
      const results = content.map(obj).filter((b) => b.type === "tool_result");
      for (const block of results) this.finishTool(block, ts);
      if (!results.length) {
        prompt = content.map(obj).filter((b) => b.type === "text").map((b) => str(b.text)).join(" ");
      }
    } else if (typeof content === "string") {
      prompt = content;
    }
    if (prompt !== null && !record.isMeta) this.addPrompt(unwrapPastes(prompt), ts, isAgent);
  }

  private finishTool(block: Json, ts: number): void {
    const id = str(block.tool_use_id);
    const event = this.pending.get(id);
    if (!event) return;
    this.pending.delete(id);
    event.done = ts || Date.now() / 1000;
    this.lastInput = event.done;
    event.error = Boolean(block.is_error);
    if (event.error) event.output = clip(resultText(block.content), OUTPUT_CHARS, true);
  }

  private addPrompt(prompt: string, ts: number, isAgent: boolean): void {
    this.lastKind = "user";
    if (this.pending.size > 50) this.pending.clear();
    const text = prompt.trim();
    const interrupted = text.startsWith("[Request interrupted");
    if (interrupted) this.lastInterrupt = ts || Date.now() / 1000;
    if (!text || text.startsWith("<") || interrupted) return;
    this.lastInput = ts;
    this.events.push({
      ts, tool: "prompt", text: oneLine(text, 160), agent: isAgent, path: "", kind: "prompt",
      done: 0, error: false, detail: "", output: "",
    });
    this.turns.push({ ts, role: "user", text });
  }
}

/** Does a user or assistant record have the fields this parser relies on? (the format check) */
function wellFormed(type: string, message: unknown): boolean {
  if (!isObject(message)) return false;
  if (type === "user") return typeof message.content === "string" || Array.isArray(message.content);
  const model = message.model;
  return Boolean(model) && Array.isArray(message.content) && (model === "<synthetic>" || isObject(message.usage));
}
