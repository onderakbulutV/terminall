// One chat's state, built from what Claude Code's SDK sends: what you wrote, Claude's text (growing as it streams),
// the tools it uses with their outcome, and its permission requests. Only the main agent's messages are shown; its
// subagents' work stays inside the tool call that started them. Plain data in, plain data out: tested in node.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import type { ChatItem, ChatState, ChatStatus } from "@shared/chat";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const firstLine = (s: string, max = 160): string => {
  const line = s.split("\n").find((l) => l.trim()) ?? "";
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
};
const OUTPUT_MAX = 4000;
const realFolder = (path: string): string => { try { return realpathSync(path); } catch { return path; } };

/** `path` as it reads from `cwd` when it is inside it ("src/app.ts"), else as it is. */
export const shortPath = (path: string, cwd: string): string =>
  cwd && path.startsWith(cwd.replace(/\/+$/, "") + "/") ? path.slice(cwd.replace(/\/+$/, "").length + 1) : path;

/** A tool call in one line: the command, file, pattern or address it is about (files inside `cwd` by their path in
 *  it). */
export function toolSummary(tool: string, input: unknown, cwd = ""): string {
  const i = obj(input);
  const path = shortPath(str(i.file_path) || str(i.notebook_path) || str(i.path), cwd);
  switch (tool) {
    case "Bash": return firstLine(str(i.command));
    case "Read": case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": return path;
    case "Grep": return `“${str(i.pattern)}”${path ? " in " + path : ""}`;
    case "Glob": return str(i.pattern);
    case "WebFetch": return str(i.url);
    case "WebSearch": return str(i.query);
    case "Task": case "Agent": return str(i.description);
    case "TodoWrite": return "the to-do list";
    default: return firstLine(JSON.stringify(i), 120);
  }
}

/** What a permission request shows in full: the whole command, or the file and what goes into it. */
export function permissionDetail(tool: string, input: unknown, cwd = ""): string {
  const i = obj(input);
  const file = shortPath(str(i.file_path), cwd);
  if (tool === "Bash") return str(i.command);
  if (tool === "Write") return `${file}\n\n${str(i.content).slice(0, 2000)}`;
  if (tool === "Edit") return `${file}\n\n- ${str(i.old_string).slice(0, 1000)}\n+ ${str(i.new_string).slice(0, 1000)}`;
  return JSON.stringify(i, null, 2).slice(0, 2000);
}

/** A tool result's text, shortened. */
function resultText(content: unknown): string {
  const text = typeof content === "string" ? content
    : Array.isArray(content) ? content.map((b) => str(obj(b).text)).filter(Boolean).join("\n") : "";
  return text.length > OUTPUT_MAX ? text.slice(0, OUTPUT_MAX) + "\n…" : text;
}

export class Conversation {
  private items: ChatItem[] = [];
  private status: ChatStatus = "starting";
  private sessionId = "";
  private model = "";
  /** The text Claude is streaming now, by its block's index in the streamed message (for the deltas). */
  private live = new Map<number, string>();
  /** Streamed texts not yet matched with a whole message, oldest first. Claude Code sends each block as a message of
   *  its own, so a whole text is matched by order, not by its index. */
  private unmatched: string[] = [];

  /** The folder as Claude Code names its files: with links resolved (macOS's /var is /private/var). */
  private readonly root: string;

  constructor(readonly id: string, readonly cwd: string, model = "", earlier: ChatItem[] = []) {
    this.root = realFolder(cwd);
    this.model = model;
    this.items = earlier.map((item) => (item.kind === "permission" && !item.answer ? { ...item, answer: "denied" } : item));
  }

  state(): ChatState {
    return { id: this.id, cwd: this.cwd, status: this.status, sessionId: this.sessionId, model: this.model, items: [...this.items] };
  }

  /** You sent a message: Claude is working on it. */
  you(text: string): void {
    this.items.push({ kind: "you", id: randomUUID(), text });
    this.status = "working";
  }

  note(text: string, tone: "info" | "error" = "info"): void {
    this.items.push({ kind: "note", id: randomUUID(), text, tone });
  }

  /** Claude asks to use a tool. */
  ask(id: string, tool: string, input: unknown): void {
    this.items.push({ kind: "permission", id, tool, summary: toolSummary(tool, input, this.root), detail: permissionDetail(tool, input, this.root), answer: "" });
    this.status = "waiting";
  }

  /** You answered a permission request. */
  answered(id: string, allow: boolean): void {
    this.update(id, (item) => (item.kind === "permission" ? { ...item, answer: allow ? "allowed" : "denied" } : item));
    if (!this.items.some((i) => i.kind === "permission" && !i.answer)) this.status = "working";
  }

  ended(): void {
    this.status = "ended";
    this.settle();
  }

  /** One message from the SDK; true when the state changed. */
  take(message: unknown): boolean {
    const m = obj(message);
    if (m.parent_tool_use_id) return false;                  // a subagent's: inside its tool call
    if (m.type === "system" && m.subtype === "init") {
      this.sessionId = str(m.session_id);
      this.model = str(m.model) || this.model;
      return true;
    }
    if (m.type === "stream_event") return this.stream(obj(m.event));
    if (m.type === "assistant") return this.assistant(obj(m.message));
    if (m.type === "user") return this.results(obj(m.message));
    if (m.type === "result") {
      if (m.is_error || (str(m.subtype) && m.subtype !== "success")) {
        this.note(str(m.result) || "Claude stopped with an error.", "error");
      }
      this.live.clear();
      this.settle();
      if (this.status !== "ended") this.status = "idle";
      return true;
    }
    return false;
  }

  private stream(e: Obj): boolean {
    if (e.type === "message_start") { this.live.clear(); return false; }
    if (e.type === "content_block_start" && obj(e.content_block).type === "text") {
      const id = randomUUID();
      this.live.set(Number(e.index), id);
      this.unmatched.push(id);
      this.items.push({ kind: "claude", id, text: "", live: true });
      return true;
    }
    if (e.type === "content_block_delta" && obj(e.delta).type === "text_delta") {
      const id = this.live.get(Number(e.index));
      if (!id) return false;
      const add = str(obj(e.delta).text);
      this.update(id, (item) => (item.kind === "claude" ? { ...item, text: item.text + add } : item));
      return true;
    }
    return false;
  }

  /** A whole message: its text replaces what streamed, and its tool calls are listed. */
  private assistant(message: Obj): boolean {
    const blocks = Array.isArray(message.content) ? message.content.map(obj) : [];
    blocks.forEach((b) => {
      if (b.type === "text") {
        const id = this.unmatched.shift();
        if (id) this.update(id, (item) => (item.kind === "claude" ? { ...item, text: str(b.text), live: false } : item));
        else if (str(b.text).trim()) this.items.push({ kind: "claude", id: randomUUID(), text: str(b.text) });
      } else if (b.type === "tool_use") {
        this.items.push({ kind: "tool", id: str(b.id), tool: str(b.name), summary: toolSummary(str(b.name), b.input, this.root), status: "running", output: "" });
      }
    });
    return blocks.length > 0;
  }

  /** The turn ended: what streamed and never came whole stays as it streamed. */
  private settle(): void {
    for (const id of this.unmatched) this.update(id, (item) => (item.kind === "claude" ? { ...item, live: false } : item));
    this.unmatched = [];
  }

  /** Tool results: each tool call gets its outcome. */
  private results(message: Obj): boolean {
    const blocks = Array.isArray(message.content) ? message.content.map(obj) : [];
    let changed = false;
    for (const b of blocks) {
      if (b.type !== "tool_result") continue;
      this.update(str(b.tool_use_id), (item) => (item.kind === "tool"
        ? { ...item, status: b.is_error ? "error" : "done", output: resultText(b.content) } : item));
      changed = true;
    }
    return changed;
  }

  private update(id: string, change: (item: ChatItem) => ChatItem): void {
    this.items = this.items.map((item) => (item.id === id ? change(item) : item));
  }
}
