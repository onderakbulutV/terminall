// One chat's state, whoever answers in it: what you wrote, the agent's text (growing as it streams), the tools it
// uses with their outcome, its permission requests and notes. Each agent's reader turns what its SDK sends into
// these steps. Plain data in, plain data out: tested in node.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import type { AgentEvent } from "@shared/agentHost";
import type { ChatAgent, ChatItem, ChatState, ChatStatus } from "@shared/chat";

const realFolder = (path: string): string => { try { return realpathSync(path); } catch { return path; } };

export type { ToolStatus } from "@shared/agentHost";
import type { ToolStatus } from "@shared/agentHost";

export class Conversation {
  private items: ChatItem[] = [];
  private status: ChatStatus = "starting";
  private sessionId = "";
  private model = "";
  /** The folder as the agent names its files: with links resolved (macOS's /var is /private/var). */
  readonly root: string;

  constructor(readonly id: string, readonly agent: ChatAgent, readonly cwd: string, model = "", earlier: ChatItem[] = [],
    readonly workspace = "") {
    this.root = realFolder(cwd);
    this.model = model;
    this.items = earlier.map((item) => (item.kind === "permission" && !item.answer ? { ...item, answer: "denied" } : item));
  }

  state(): ChatState {
    return { id: this.id, agent: this.agent, cwd: this.cwd, status: this.status, sessionId: this.sessionId, model: this.model,
      items: [...this.items], ...(this.workspace ? { workspace: this.workspace } : {}) };
  }

  /** The agent's session started (or its model became known). */
  started(sessionId: string, model = ""): void {
    this.sessionId = sessionId || this.sessionId;
    this.model = model || this.model;
  }

  /** You sent a message: the agent is working on it. */
  you(text: string): void {
    this.items.push({ kind: "you", id: randomUUID(), text });
    this.status = "working";
  }

  /** The agent's text, new or grown: `live` while it is still being written. */
  reply(id: string, text: string, live: boolean): void {
    if (this.items.some((i) => i.id === id)) this.update(id, (item) => (item.kind === "reply" ? { ...item, text, live } : item));
    else this.items.push({ kind: "reply", id, text, live });
  }

  /** Adds to a reply being written. */
  grow(id: string, more: string): void {
    this.update(id, (item) => (item.kind === "reply" ? { ...item, text: item.text + more } : item));
  }

  /** A reply is finished as it is. */
  settle(id: string): void {
    this.update(id, (item) => (item.kind === "reply" ? { ...item, live: false } : item));
  }

  /** A tool call, new or with news: its one-line summary, its status and (once it ran) its output. */
  tool(id: string, tool: string, summary: string, status: ToolStatus, output = ""): void {
    if (this.items.some((i) => i.id === id)) this.update(id, (item) => (item.kind === "tool" ? { ...item, summary, status, output: output || item.output } : item));
    else this.items.push({ kind: "tool", id, tool, summary, status, output });
  }

  /** A tool call ran: how it went and its output. */
  toolResult(id: string, status: ToolStatus, output: string): void {
    this.update(id, (item) => (item.kind === "tool" ? { ...item, status, output } : item));
  }

  note(text: string, tone: "info" | "error" = "info"): void {
    this.items.push({ kind: "note", id: randomUUID(), text, tone });
  }

  /** The agent asks to use a tool. */
  ask(id: string, tool: string, summary: string, detail: string): void {
    this.items.push({ kind: "permission", id, tool, summary, detail, answer: "" });
    this.status = "waiting";
  }

  /** You answered a permission request. */
  answered(id: string, allow: boolean): void {
    this.update(id, (item) => (item.kind === "permission" ? { ...item, answer: allow ? "allowed" : "denied" } : item));
    if (!this.items.some((i) => i.kind === "permission" && !i.answer)) this.status = "working";
  }

  /** The agent finished its turn: your turn. */
  idle(): void {
    for (const item of this.items) if (item.kind === "reply" && item.live) this.settle(item.id);
    if (this.status !== "ended") this.status = "idle";
  }

  ended(): void {
    this.idle();
    this.status = "ended";
  }

  apply(e: AgentEvent): void {
    switch (e.type) {
      case "session": return this.started(e.sessionId, e.model);
      case "reply": return this.reply(e.id, e.text, e.live);
      case "reply.delta": return this.grow(e.id, e.text);
      case "tool": return this.tool(e.id, e.tool, e.summary, e.status, e.output);
      case "tool.result": return this.toolResult(e.id, e.status, e.output);
      case "permission": return this.ask(e.id, e.tool, e.summary, e.detail);
      case "permission.answered": return this.answered(e.id, e.allowed);
      case "note": return this.note(e.text, e.tone);
      case "turn.done": return this.idle();
      case "tasks": case "ended": return;
    }
  }

  private update(id: string, change: (item: ChatItem) => ChatItem): void {
    this.items = this.items.map((item) => (item.id === id ? change(item) : item));
  }
}
