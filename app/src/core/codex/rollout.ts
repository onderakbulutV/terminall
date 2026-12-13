// Incremental parser for Codex rollout files (~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<thread>.jsonl).
//
// Each line is {"timestamp", "type", "payload"}. Codex writes its history in one of two modes, named in the
// first session_meta line:
// - paginated: what happened arrives as event_msg/item_completed items (UserMessage, AgentMessage,
//   CommandExecution, FileChange…); the tool calls themselves are response_item lines whose output follows
//   when the call returns.
// - legacy: user_message / agent_message / patch_apply_end events, and commands as function_call response
//   items with their function_call_output.
//
// It fills the same fields as a Claude transcript (events, turns, edits, pending tools, context), so the
// dashboard shows both the same way. Costs stay at zero: Codex is paid through your Codex plan, and its own
// usage limits are kept in `limits` instead.
import { dirname } from "node:path";
import { clip, oneLine, parseTs, shortPath } from "@shared/format";
import { completeLines, type ReadTail } from "../files";
import { arr, isObject, num, obj, parseLine, str, type Json } from "../json";
import { DETAIL_CHARS } from "../claude/records";
import { Transcript, type MessageRecord, type ToolEvent, type TranscriptOptions } from "../claude/transcript";
import { callText } from "./calls";
import { readLimits, type CodexLimits } from "./limits";

const OUTPUT_CHARS = 2000; // the end of a failed tool's output
/** Lines that carry nothing the dashboard shows; skipped before parsing the JSON. */
const SKIP = ['"type":"world_state"', '"type":"reasoning"', '"type":"additional_tools"',
  '"type":"configuration_update"', '"type":"thread_settings_applied"', '"type":"dynamic_tools_updated"'];
const CALLS = new Set(["custom_tool_call", "function_call", "local_shell_call"]);
const CALL_OUTPUTS = new Set(["custom_tool_call_output", "function_call_output"]);
const TURN_ENDS = new Set(["task_complete", "turn_complete", "turn_aborted"]);

interface ToolOptions {
  path?: string;
  done?: number;
  error?: boolean;
  detail?: string;
  output?: string;
}

export class CodexTranscript extends Transcript {
  threadId = "";
  historyMode = "legacy";
  cliVersion = "";
  window = 0;                                      // the model's context window, as Codex reports it
  busy = false;                                    // a turn is running (task_started without its end)
  busySince = 0;
  limits: CodexLimits | null = null;
  private counted = new Map<string, MessageRecord>(); // token_count usage, used when there are no usage records
  private hasUsageRecords = false;                 // the file has per-response token_usage_record lines

  constructor(path: string, private readonly settings: TranscriptOptions) {
    super(path, settings);
  }

  /** Reads what was appended since the last update. */
  override update(read: ReadTail, isAgent = false): void {
    let tail = read(this.path, this.offset);
    if (!tail) return;
    if (tail.size < this.offset) {                 // the file shrank: it was rewritten, so start again
      Object.assign(this, new CodexTranscript(this.path, this.settings));
      tail = read(this.path, 0);
      if (!tail) return;
    }
    const { lines, bytes } = completeLines(tail.chunk);
    this.offset += bytes;
    for (const line of lines) {
      this.linesSeen += 1;
      this.readRolloutLine(line, isAgent);
    }
    if (this.settings.trim !== false) this.keepRecent();
    if (!this.hasUsageRecords) this.msgs = this.counted;
  }

  private keepRecent(): void {
    if (this.events.length > 1500) this.events = this.events.slice(-1000);
    if (this.turns.length > 60) this.turns = this.turns.slice(-40);
    if (this.edits.length > 200) this.edits = this.edits.slice(-200);
  }

  private readRolloutLine(raw: Buffer, isAgent: boolean): void {
    const head = raw.subarray(0, 160);
    if (SKIP.some((s) => head.includes(s))) return;
    const record = parseLine(raw.toString("utf8"));
    if (!isObject(record) || !isObject(record.payload)) {
      this.bad += 1;
      return;
    }
    this.records += 1;
    const ts = parseTs(record.timestamp);
    if (ts) this.lastTs = Math.max(this.lastTs, ts);
    const p = record.payload;
    switch (record.type) {
      case "session_meta":
        this.threadId = str(p.id) || this.threadId;
        this.cwd = str(p.cwd) || this.cwd;
        this.historyMode = str(p.history_mode) || "legacy";
        this.cliVersion = str(p.cli_version) || this.cliVersion;
        break;
      case "turn_context":
        this.model = str(p.model) || this.model;
        this.cwd = str(p.cwd) || this.cwd;
        break;
      case "token_usage_record":
        this.readUsageRecord(ts, p);
        break;
      case "event_msg":
        this.readEvent(ts, p, isAgent);
        break;
      case "response_item":
        this.readResponseItem(ts, p, isAgent);
        break;
    }
  }

  // ---- usage

  private readUsageRecord(ts: number, p: Json): void {
    const usage = obj(p.usage);
    const key = str(p.response_id) || `r${this.msgs.size}`;
    if (!this.hasUsageRecords) {
      this.hasUsageRecords = true;
      this.msgs = new Map();
    }
    this.msgs.set(key, { ts, cost: 0, output: int(usage.output_tokens), total: int(usage.total_tokens), model: this.model });
  }

  private readTokenCount(ts: number, p: Json): void {
    const info = obj(p.info);
    const last = obj(info.last_token_usage);
    if (Object.keys(last).length) {
      const total = int(last.total_tokens);
      this.counted.set(`t${this.counted.size}`, { ts, cost: 0, output: int(last.output_tokens), total, model: this.model });
      const context = total - int(last.reasoning_output_tokens);
      if (context > 0) {
        this.context = context;
        this.contextPeak = Math.max(this.contextPeak, context);
      }
    }
    if (int(info.model_context_window)) this.window = int(info.model_context_window);
    this.limits = readLimits(p.rate_limits, ts) ?? this.limits;
  }

  // ---- events

  private readEvent(ts: number, p: Json, isAgent: boolean): void {
    const kind = str(p.type);
    const legacy = this.historyMode !== "paginated";
    if (kind === "task_started" || kind === "turn_started") {
      this.busy = true;
      this.busySince = ts;
      if (int(p.model_context_window)) this.window = int(p.model_context_window);
    } else if (TURN_ENDS.has(kind)) {
      this.endTurn(ts, kind === "turn_aborted");
    } else if (kind === "token_count") {
      this.readTokenCount(ts, p);
    } else if (kind === "item_completed") {
      this.readItem(ts, obj(p.item), isAgent);
    } else if (kind === "user_message" && legacy) {
      this.addUserText(ts, str(p.message), isAgent);
    } else if (kind === "agent_message" && legacy) {
      this.addReply(ts, str(p.message));
    } else if (kind === "patch_apply_end" && (p.success === undefined || Boolean(p.success))) {
      this.addFileChanges(ts, p.changes, isAgent);
    } else if (kind === "web_search_end" && legacy) {
      this.addTool(ts, "WebSearch", str(p.query), isAgent, { done: ts });
    }
  }

  private endTurn(ts: number, aborted: boolean): void {
    this.busy = false;
    this.busySince = ts;
    this.lastStop = "end_turn";
    if (aborted) this.lastInterrupt = ts;          // an interrupted turn: its answer may be partial
    this.pending.clear();
  }

  private readItem(ts: number, item: Json, isAgent: boolean): void {
    const kind = str(item.type);
    if (kind === "UserMessage") this.addUserText(ts, texts(item.content), isAgent);
    else if (kind === "AgentMessage") this.addReply(ts, texts(item.content));
    else if (kind === "CommandExecution") this.addCommand(ts, item, isAgent);
    else if (kind === "FileChange" && (item.status === undefined || item.status === "completed")) {
      this.addFileChanges(ts, item.changes, isAgent);
    }
    else if ((kind === "WebSearch" || kind === "Extension") && str(item.query)) {
      this.addTool(ts, "WebSearch", str(item.query), isAgent, { done: ts });
    } else if (kind === "McpToolCall") {
      const name = `mcp ${str(item.server)}.${str(item.tool)}`.trim();
      this.addTool(ts, name, "", isAgent, { done: ts, error: item.status === "failed" });
    }
  }

  private addUserText(ts: number, raw: string, isAgent: boolean): void {
    const text = raw.trim();
    if (!text) return;
    this.lastKind = "user";
    this.lastPrompt = text;
    this.events.push(event(ts, "prompt", oneLine(text, 160), isAgent, { kind: "prompt" }));
    this.turns.push({ ts, role: "user", text });
  }

  private addReply(ts: number, raw: string): void {
    const text = raw.trim();
    if (!text) return;
    this.lastKind = "text";
    const last = this.turns[this.turns.length - 1];
    if (last && last.role === "assistant") {
      last.text += "\n\n" + text;
      last.ts = ts;
    } else {
      this.turns.push({ ts, role: "assistant", text });
    }
  }

  private addTool(ts: number, tool: string, text: string, isAgent: boolean, options: ToolOptions = {}): ToolEvent {
    const { path = "", done = 0, error = false, detail = "", output = "" } = options;
    const ev = event(ts, tool, oneLine(text, 120), isAgent, {
      path, done, error, detail: clip(detail || text, DETAIL_CHARS), output: error ? clip(output, OUTPUT_CHARS, true) : "",
    });
    this.events.push(ev);
    this.lastKind = "tool";
    if (path) this.dirs.set(dirname(path), ts);
    return ev;
  }

  /** A finished command, shown as Read, Grep, Glob or Bash from how Codex parsed it. */
  private addCommand(ts: number, item: Json, isAgent: boolean): void {
    const duration = obj(item.duration);
    const start = ts - (num(duration.secs) + num(duration.nanos) / 1e9);
    const exitCode = item.exit_code;
    const error = item.status === "failed" || (exitCode !== undefined && exitCode !== null && exitCode !== 0);
    const cwd = fileUrlPath(str(item.cwd));
    const command = commandLine(item.command);
    let output = "";
    if (error) {
      const printed = str(item.aggregated_output).trimEnd();
      output = (printed ? printed + "\n" : "") + `exit code ${exitCode ?? "None"}`;
    }
    const extra = { done: ts, error, detail: `$ ${command}` + (cwd ? `\n# in ${cwd}` : ""), output };
    const parsed = arr(item.parsed_cmd).filter(isObject);
    if (parsed.length && parsed.every((c) => c.type === "read")) {
      for (const c of parsed) {
        const path = str(c.path) || str(c.name);
        const full = cwd && path && !path.startsWith("/") ? joinPath(cwd, path) : path;
        this.addTool(start, "Read", shortPath(full, this.settings.home), isAgent, { ...extra, path: full });
      }
    } else if (parsed.length && parsed.every((c) => c.type === "search" || c.type === "list_files")) {
      const c = parsed[0];
      const tool = c.type === "search" ? "Grep" : "Glob";
      this.addTool(start, tool, str(c.query) || str(c.path) || str(c.cmd), isAgent, extra);
    } else {
      this.addTool(start, "Bash", (parsed.length ? str(parsed[0].cmd) : "") || command, isAgent, extra);
    }
  }

  /** Edits and new files, from a FileChange item or a legacy patch_apply_end. */
  private addFileChanges(ts: number, changes: unknown, isAgent: boolean): void {
    for (const [path, change] of Object.entries(obj(changes))) {
      const kind = changeKind(change);
      const tool = kind === "add" ? "Write" : "Edit";
      const diff = str(obj(change).unified_diff);
      this.addTool(ts, tool, shortPath(path, this.settings.home), isAgent, {
        path, done: ts, detail: `${kind || "update"} ${path}` + (diff ? `\n${diff}` : ""),
      });
      this.edits.push({ ts, path, tool });
    }
  }

  // ---- tool calls (pending until their output arrives)

  private readResponseItem(ts: number, p: Json, isAgent: boolean): void {
    const kind = str(p.type);
    if (CALLS.has(kind)) {
      const callId = str(p.call_id) || str(p.id);
      if (!callId || p.status === "incomplete") return;
      const text = callText(p);
      // paginated: what the call did arrives as an item_completed; until then it only shows as running
      const ev = this.historyMode === "paginated"
        ? event(ts, "Bash", oneLine(text, 120), isAgent)
        : this.addTool(ts, "Bash", text, isAgent);
      this.pending.set(callId, ev);
    } else if (CALL_OUTPUTS.has(kind)) {
      const callId = str(p.call_id);
      const ev = this.pending.get(callId);
      if (!ev) return;
      this.pending.delete(callId);
      ev.done = ts;
    }
  }
}

/** A tool event with the defaults of one that is still running. */
function event(ts: number, tool: string, text: string, agent: boolean, fields: Partial<ToolEvent> = {}): ToolEvent {
  return { ts, tool, text, agent, path: "", kind: "tool", done: 0, error: false, detail: "", output: "", ...fields };
}

/** The text of a message's content items ({"type": "text"|"Text"|"input_text"|"output_text", "text"}). */
function texts(content: unknown): string {
  if (typeof content === "string") return content;
  return arr(content).filter(isObject).map((c) => c.text).filter((t): t is string => typeof t === "string").join("\n");
}

/** The command line of a CommandExecution: the script of `zsh -lc <script>`, the last argument. */
function commandLine(command: unknown): string {
  if (Array.isArray(command)) return command.length ? String(command[command.length - 1]) : "";
  return command ? String(command) : "";
}

/** "add", "update", "delete"… A legacy change is {"update": {...}}, a newer one {"type": "update", ...}. */
function changeKind(change: unknown): string {
  if (!isObject(change)) return "";
  if (typeof change.type === "string") return change.type;
  const keys = Object.keys(change);
  return keys.length === 1 && (change.type === undefined || change.type === null) ? keys[0] : "";
}

function fileUrlPath(path: string): string {
  return path.startsWith("file://") ? path.slice("file://".length) : path;
}

/** As os.path.join for a relative path: no normalising. */
function joinPath(dir: string, path: string): string {
  return dir.endsWith("/") ? dir + path : `${dir}/${path}`;
}

/** A token count as a whole number (0 when missing). */
function int(value: unknown): number {
  return Math.trunc(num(value));
}
