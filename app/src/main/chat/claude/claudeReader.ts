// Turns what Claude Code's SDK sends into a chat's steps. Only the main agent's messages are shown; its subagents'
// work stays inside the tool call that started them.
import { toolLabel } from "./gitTools";
import { randomUUID } from "node:crypto";
import type { Conversation } from "../conversation";
import { clip, toolSummary } from "../toolText";

type Obj = Record<string, unknown>;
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

  constructor(private readonly c: Conversation) {}

  /** One message from the SDK; true when the conversation changed. */
  take(message: unknown): boolean {
    const m = obj(message);
    if (m.parent_tool_use_id) return false;                  // a subagent's: inside its tool call
    if (m.type === "system" && m.subtype === "init") { this.c.started(str(m.session_id), str(m.model)); return true; }
    if (m.type === "stream_event") return this.stream(obj(m.event));
    if (m.type === "assistant") return this.assistant(obj(m.message));
    if (m.type === "user") return this.results(obj(m.message));
    if (m.type === "result") {
      if (m.is_error || (str(m.subtype) && m.subtype !== "success")) this.c.note(str(m.result) || "Claude stopped with an error.", "error");
      this.live.clear();
      this.unmatched = [];
      this.c.idle();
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
      this.c.reply(id, "", true);
      return true;
    }
    if (e.type === "content_block_delta" && obj(e.delta).type === "text_delta") {
      const id = this.live.get(Number(e.index));
      if (!id) return false;
      this.c.grow(id, str(obj(e.delta).text));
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
        if (id) this.c.reply(id, str(b.text), false);
        else if (str(b.text).trim()) this.c.reply(randomUUID(), str(b.text), false);
      } else if (b.type === "tool_use") {
        this.c.tool(str(b.id), toolLabel(str(b.name)), toolSummary(str(b.name), b.input, this.c.root), "running");
      }
    }
    return blocks.length > 0;
  }

  /** Tool results: each tool call gets its outcome. */
  private results(message: Obj): boolean {
    const blocks = Array.isArray(message.content) ? message.content.map(obj) : [];
    let changed = false;
    for (const b of blocks) {
      if (b.type !== "tool_result") continue;
      this.c.toolResult(str(b.tool_use_id), b.is_error ? "error" : "done", resultText(b.content));
      changed = true;
    }
    return changed;
  }
}
