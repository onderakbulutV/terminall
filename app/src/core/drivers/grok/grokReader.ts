// Turns what Grok's agent tells about a turn (session/update: its reply in pieces, its tool calls as they start and
// change, its plan) into a chat's steps, and says what a permission request asks. The turn's end is the engine's.
import type { Action, AgentEvent, ToolStatus } from "@shared/agentHost";
import { clip, firstLine, shortPath } from "../toolText";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

/** A tool call as known so far: its updates change only what they name. */
interface ToolCall {
  id: string;
  title: string;
  /** What Grok itself calls the tool ("List Files"), only to show: what is asked goes by `kind`. */
  label: string;
  kind: string;
  status: string;
  content: Obj[];
  locations: Obj[];
  rawInput: unknown;
  rawOutput: unknown;
}

/** What a permission request shows and asks. */
export interface Asked {
  tool: string;
  summary: string;
  detail: string;
  action: Action;
}

const LABEL: Record<string, string> = {
  execute: "Command", edit: "Edit", delete: "Edit", move: "Edit", read: "Read", search: "Search", fetch: "Fetch", think: "Think",
};
const STATUS: Record<string, ToolStatus> = { completed: "done", failed: "error" };
const STEP_MARK: Record<string, string> = { completed: "✓", in_progress: "›" };
const FILES = new Set(["edit", "delete", "move"]);

const words = (v: unknown): string | null =>
  (v === undefined ? "" : typeof v === "string" ? v : Array.isArray(v) ? v.map(String).join(" ") : null);

/** The whole command a call runs: its command and its arguments, "" when it doesn't say or says it in a shape that
 *  can't be read whole (then it is asked, never checked by its first word only). */
const commandOf = (call: ToolCall): string => {
  const input = obj(call.rawInput);
  const command = words(input.command), args = words(input.args ?? input.arguments);
  if (command === null || args === null || !command) return "";
  return args ? `${command} ${args}` : command;
};

const pathsOf = (call: ToolCall): string[] =>
  [...new Set([...call.locations.map((l) => str(l.path)), ...call.content.filter((c) => c.type === "diff").map((c) => str(c.path))].filter(Boolean))];

export class GrokReader {
  private readonly calls = new Map<string, ToolCall>();
  /** The reply being written, or null between replies. */
  private reply: { id: string; text: string } | null = null;
  private replies = 0;

  constructor(private readonly emit: (event: AgentEvent) => void, private readonly root: string) {}

  /** One session/update. */
  take(update: unknown): void {
    const u = obj(update);
    switch (str(u.sessionUpdate)) {
      case "agent_message_chunk": return this.chunk(str(u.messageId), obj(u.content));
      case "tool_call": case "tool_call_update": {
        this.finish();
        const call = this.merge(u);
        this.emit({ type: "tool", id: call.id, tool: this.label(call), summary: this.summary(call), status: STATUS[call.status] ?? "running",
          ...(this.output(call) ? { output: this.output(call) } : {}) });
        return;
      }
      case "plan": {
        const steps = list(u.entries);
        this.emit({ type: "tool", id: "plan", tool: "To-do", summary: `${steps.filter((s) => s.status === "completed").length} of ${steps.length} done`,
          status: steps.every((s) => s.status === "completed") ? "done" : "running",
          output: steps.map((s) => `${STEP_MARK[str(s.status)] ?? "○"} ${str(s.content)}`).join("\n") });
        return;
      }
      default: return;                    // its thoughts, your own message and the rest stay out
    }
  }

  /** Ends the reply being written, as a whole; its text ("" when none was being written). */
  finish(): string {
    const reply = this.reply;
    this.reply = null;
    if (!reply?.text.trim()) return "";
    this.emit({ type: "reply", id: reply.id, text: reply.text, live: false });
    return reply.text;
  }

  /** What a permission request for this tool call asks, in one line, in full, and in Grok's own terms. */
  asked(toolCall: unknown): Asked {
    const call = this.merge(obj(toolCall));
    const tool = this.label(call);
    const command = call.kind === "execute" ? commandOf(call) : "";
    if (command) return { tool, summary: firstLine(command), detail: command, action: { kind: "command", command } };
    const paths = FILES.has(call.kind) ? pathsOf(call) : [];
    if (paths.length) {
      const diffs = call.content.filter((c) => c.type === "diff").map((c) =>
        `${shortPath(str(c.path), this.root)}\n${str(c.oldText) ? `- ${str(c.oldText).slice(0, 1000)}\n` : ""}+ ${str(c.newText).slice(0, 1000)}`);
      return { tool, summary: this.summary(call), detail: diffs.join("\n\n") || call.title, action: { kind: "files", paths } };
    }
    // a command or a change that doesn't say what it is, and any other tool: named so that a check never takes it
    // for a tool it knows, so you are asked
    const input = obj(call.rawInput);
    return { tool, summary: this.summary(call), detail: JSON.stringify(input, null, 2).slice(0, 2000),
      action: { kind: "tool", name: `Grok ${call.kind}`, input, ...(call.title ? { description: call.title } : {}) } };
  }

  private chunk(messageId: string, content: Obj): void {
    if (content.type !== "text") return;
    if (this.reply && messageId && this.reply.id !== messageId) this.finish();
    if (!this.reply) this.reply = { id: messageId || `reply-${++this.replies}`, text: "" };
    this.reply.text += str(content.text);
    this.emit({ type: "reply.delta", id: this.reply.id, text: str(content.text) });
  }

  private merge(u: Obj): ToolCall {
    const id = str(u.toolCallId);
    const was = this.calls.get(id) ?? { id, title: "", label: "", kind: "other", status: "pending", content: [], locations: [], rawInput: undefined, rawOutput: undefined };
    const call: ToolCall = {
      id,
      title: str(u.title) || was.title,
      label: str(obj(obj(u._meta)["x.ai/tool"]).label).slice(0, 40) || was.label,
      kind: str(u.kind) || was.kind,
      status: str(u.status) || was.status,
      content: Array.isArray(u.content) ? list(u.content) : was.content,
      locations: Array.isArray(u.locations) ? list(u.locations) : was.locations,
      rawInput: u.rawInput ?? was.rawInput,
      rawOutput: u.rawOutput ?? was.rawOutput,
    };
    if (id) this.calls.set(id, call);
    return call;
  }

  private label(call: ToolCall): string {
    return LABEL[call.kind] ?? (call.label || "Tool");
  }

  private summary(call: ToolCall): string {
    if (call.kind === "execute") return firstLine(commandOf(call) || call.title);
    if (FILES.has(call.kind) || call.kind === "read") {
      const paths = pathsOf(call).map((p) => shortPath(p, this.root));
      if (paths.length) return firstLine(paths.join(", "));
    }
    return firstLine(call.title);
  }

  private output(call: ToolCall): string {
    const parts = call.content.map((c) => {
      if (c.type === "content") return str(obj(c.content).text);
      if (c.type === "diff") return `${c.oldText ? "Changed" : "Added"} ${shortPath(str(c.path), this.root)}`;
      return "";
    }).filter(Boolean);
    if (!parts.length && call.rawOutput !== undefined) {
      const raw = call.rawOutput;
      parts.push(typeof raw === "string" ? raw : str(obj(raw).output) || str(obj(raw).stdout) || JSON.stringify(raw));
    }
    return clip(parts.join("\n"));
  }
}
