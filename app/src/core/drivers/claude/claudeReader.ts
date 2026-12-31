// Turns what Claude Code's SDK sends into a chat's steps. Only the main agent's messages are shown; its subagents'
// work stays inside the tool call that started them, told apart as their own events (which sub-agent, its model, the
// tools it uses).
import { claudeUsage, claudeWait } from "../../agent/planUsage";
import { limitReached } from "../../agent/planLimit";
import { randomUUID } from "node:crypto";
import { signInMessage } from "@shared/agentAccounts";
import type { AgentEvent } from "@shared/agentHost";
import { authFailure } from "../../agent/accounts";
import { clip, toolLabel, toolSummary } from "../toolText";

type Obj = Record<string, unknown>;
/** The tools with which Claude Code starts a sub-agent of its own. */
const SUBAGENT_TOOLS = new Set(["Task", "Agent"]);
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A tool result's text. */
const resultText = (content: unknown): string => clip(typeof content === "string" ? content
  : Array.isArray(content) ? content.map((b) => str(obj(b).text)).filter(Boolean).join("\n") : "");

export class ClaudeReader {
  /** The text streaming now, by its block's index in the streamed message (for the deltas). */
  private live = new Map<number, string>();
  /** Streamed texts not yet matched with a whole message, oldest first. Claude Code sends each block as a message of
   *  its own, so a whole text is matched by order, not by its index. */
  private unmatched: string[] = [];
  /** This turn failed because Claude Code's sign-in is needed (said once, in safe words). */
  private signedOut = false;
  /** This turn was refused because the plan is used up, and whether Claude Code said it waits for the plan by itself. */
  private limited = false;
  private waits = false;
  /** Its sub-agents by the tool call that started them: their task, and their model once a message of theirs said. */
  private subs = new Map<string, { task: string; model: string }>();

  constructor(private readonly emit: (event: AgentEvent) => void, private readonly root: string,
    private readonly label: (tool: string) => string = toolLabel) {}

  /** One message from the SDK; true when the conversation changed. */
  take(message: unknown): boolean {
    const m = obj(message);
    if (m.parent_tool_use_id) return this.sub(str(m.parent_tool_use_id), m);   // a subagent's: inside its tool call
    if (m.type === "system" && m.subtype === "init") { this.emit({ type: "session", sessionId: str(m.session_id), model: str(m.model) }); return true; }
    if (m.type === "stream_event") return this.stream(obj(m.event));
    if (m.type === "rate_limit_event") {
      for (const usage of claudeUsage(m.rate_limit_info)) this.emit({ type: "usage", ...usage });
      return false;
    }
    const wait = claudeWait(m);
    if (wait) {
      this.emit({ type: "usage", ...wait });
      if (this.waits) return false;
      this.waits = true;
      this.emit({ type: "note", text: "Your Claude Code plan is used up: it goes on when the plan's window starts over.", tone: "info", limited: true });
      return true;
    }
    if (m.type === "assistant") {
      if (limitReached(m)) this.limited = true;
      if (m.error === "authentication_failed" && !this.signedOut) this.signOut();
      return this.assistant(obj(m.message));
    }
    if (m.type === "user") return this.results(obj(m.message));
    if (m.type === "system" && m.subtype === "permission_denied") {
      this.emit({ type: "turned.down", what: str(m.tool_name), why: str(m.decision_reason) || str(m.message) });
      return true;
    }
    if (m.type === "system" && m.subtype === "background_tasks_changed") {
      this.emit({ type: "tasks", running: Array.isArray(m.tasks) ? m.tasks.length : 0 });
      return false;
    }
    if (m.type === "result") {
      const failed = Boolean(m.is_error) || (Boolean(str(m.subtype)) && m.subtype !== "success");
      const signedOut = failed && (this.signedOut || authFailure(str(m.result))
        || (Array.isArray(m.errors) && m.errors.some((x) => authFailure(x))));
      if (signedOut && !this.signedOut) this.signOut();
      const errors = Array.isArray(m.errors) ? m.errors : [];
      const limited = failed && !signedOut && (this.limited || [str(m.result), ...errors].some(limitReached));
      const error = signedOut ? signInMessage("claude") : failed ? str(m.result) || str(m.subtype) || "Claude stopped with an error." : "";
      if (failed && !signedOut) this.emit({ type: "note", text: str(m.result) || "Claude stopped with an error.", tone: "error",
        ...(limited ? { limited } : {}) });
      this.live.clear();
      this.unmatched = [];
      this.signedOut = this.limited = this.waits = false;
      this.emit({ type: "turn.done", status: failed ? "failed" : "completed", ...(failed ? { error } : { answer: str(m.result) }),
        ...(signedOut ? { signIn: "claude" as const } : {}), ...(limited ? { limited } : {}) });
      return true;
    }
    return false;
  }

  private signOut(): void {
    this.signedOut = true;
    this.emit({ type: "note", text: signInMessage("claude"), tone: "error", signIn: "claude" });
  }

  private stream(e: Obj): boolean {
    if (e.type === "message_start") { this.live.clear(); return false; }
    if (e.type === "content_block_start" && obj(e.content_block).type === "text") {
      const id = randomUUID();
      this.live.set(Number(e.index), id);
      this.unmatched.push(id);
      this.emit({ type: "reply", id, text: "", live: true });
      return true;
    }
    if (e.type === "content_block_delta" && obj(e.delta).type === "text_delta") {
      const id = this.live.get(Number(e.index));
      if (!id) return false;
      this.emit({ type: "reply.delta", id, text: str(obj(e.delta).text) });
      return true;
    }
    return false;
  }

  /** A whole message: its text replaces what streamed, and its tool calls are listed. */
  private assistant(message: Obj): boolean {
    const blocks = Array.isArray(message.content) ? message.content.map(obj) : [];
    for (const b of blocks) {
      if (b.type === "text") {
        const id = this.unmatched.shift();
        if (id) this.emit({ type: "reply", id, text: str(b.text), live: false });
        else if (str(b.text).trim()) this.emit({ type: "reply", id: randomUUID(), text: str(b.text), live: false });
      } else if (b.type === "tool_use") {
        this.emit({ type: "tool", id: str(b.id), tool: this.label(str(b.name)), summary: toolSummary(str(b.name), b.input, this.root), status: "running" });
        if (SUBAGENT_TOOLS.has(str(b.name))) {
          const input = obj(b.input);
          const task = str(input.description) || str(input.subagent_type) || "a sub-agent";
          this.subs.set(str(b.id), { task, model: str(input.model) });
          this.emit({ type: "subagent", id: str(b.id), task, model: str(input.model), status: "running" });
        }
      }
    }
    return blocks.length > 0;
  }

  /** A sub-agent's message: its model, once it says, and the tools it uses. The chat doesn't change. */
  private sub(parent: string, m: Obj): boolean {
    const known = this.subs.get(parent);
    if (!known || m.type !== "assistant") return false;
    const message = obj(m.message);
    if (str(message.model) && str(message.model) !== known.model) {   // the model it runs on, over the one asked for
      known.model = str(message.model);
      this.emit({ type: "subagent", id: parent, ...known, status: "running" });
    }
    for (const b of Array.isArray(message.content) ? message.content.map(obj) : []) {
      if (b.type !== "tool_use") continue;
      const summary = toolSummary(str(b.name), b.input, this.root);
      this.emit({ type: "subagent.step", id: parent, text: summary ? `${this.label(str(b.name))}: ${summary}` : this.label(str(b.name)) });
    }
    return false;
  }

  /** Tool results: each tool call gets its outcome. */
  private results(message: Obj): boolean {
    const blocks = Array.isArray(message.content) ? message.content.map(obj) : [];
    let changed = false;
    for (const b of blocks) {
      if (b.type !== "tool_result") continue;
      this.emit({ type: "tool.result", id: str(b.tool_use_id), status: b.is_error ? "error" : "done", output: resultText(b.content) });
      const sub = this.subs.get(str(b.tool_use_id));
      if (sub) this.emit({ type: "subagent", id: str(b.tool_use_id), ...sub, status: b.is_error ? "failed" : "done" });
      changed = true;
    }
    return changed;
  }
}
