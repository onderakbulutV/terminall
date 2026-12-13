// The window's Claude chats: each runs Claude Code through its SDK in a folder, takes your messages one after another,
// asks the window before Claude uses a tool, and sends the window its state as it changes. The SDK is reached
// through `start` (a query function), so the tests run without it.
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ChatStart, ChatState } from "@shared/chat";
import { Conversation } from "./conversation";

/** What a running query offers (the SDK's Query, as far as chats use it). */
export interface ChatQuery extends AsyncIterable<unknown> {
  interrupt(): Promise<unknown>;
  close(): void;
}

type Permission = { behavior: "allow" } | { behavior: "deny"; message: string };
type CanUseTool = (tool: string, input: Record<string, unknown>, options: { signal: AbortSignal }) => Promise<Permission>;

export type StartQuery = (params: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => ChatQuery;

/** Your messages, handed to the SDK one by one as it asks for them. */
class Inbox implements AsyncIterable<unknown> {
  private queue: unknown[] = [];
  private waiting: ((r: IteratorResult<unknown>) => void) | null = null;
  private closed = false;

  push(text: string): void {
    const message = { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null };
    if (this.waiting) { this.waiting({ value: message, done: false }); this.waiting = null; } else this.queue.push(message);
  }

  close(): void {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<unknown> {
    return {
      next: () => {
        if (this.queue.length) return Promise.resolve({ value: this.queue.shift(), done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => { this.waiting = resolve; });
      },
    };
  }
}

interface Chat {
  conversation: Conversation;
  inbox: Inbox;
  query: ChatQuery;
  pending: Map<string, (p: Permission) => void>;
  timer: ReturnType<typeof setTimeout> | null;
}

const DENIED = "The user denied this. Ask them what to do instead.";
const isFolder = (p: string) => { try { return isAbsolute(p) && existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };

export class ChatService {
  private readonly chats = new Map<string, Chat>();
  /** Chats that ended, as they ended (to continue them with their conversation). */
  private readonly ended = new Map<string, ChatState>();

  constructor(
    private readonly startQuery: () => Promise<StartQuery>,
    private readonly publish: (state: ChatState) => void,
    /** ms between two states sent while Claude streams (the last one always goes). */
    private readonly throttle = 50,
    /** Claude Code's executable, when the SDK can't find its own (in the packaged app). */
    private readonly executable = "",
  ) {}

  async start(options: ChatStart): Promise<{ id: string } | { error: string }> {
    if (!isFolder(options.cwd)) return { error: "That folder can't be opened." };
    let run: StartQuery;
    try {
      run = await this.startQuery();
    } catch {
      return { error: "Claude Code's SDK couldn't be loaded." };
    }
    const id = randomUUID();
    const earlier = options.from ? this.ended.get(options.from) : undefined;
    const conversation = new Conversation(id, options.cwd, options.model ?? earlier?.model ?? "", earlier?.items ?? []);
    if (earlier) conversation.note("Continued.");
    const inbox = new Inbox();
    const pending = new Map<string, (p: Permission) => void>();
    const canUseTool: CanUseTool = (tool, input, { signal }) => this.ask(id, tool, input, signal);
    const query = run({
      prompt: inbox,
      options: {
        cwd: options.cwd,
        ...(options.model ? { model: options.model } : {}),
        ...(options.resume ? { resume: options.resume } : {}),
        permissionMode: "default",                       // every tool that needs it is asked through canUseTool
        includePartialMessages: true,
        systemPrompt: { type: "preset", preset: "claude_code" },
        canUseTool,
        ...(this.executable ? { pathToClaudeCodeExecutable: this.executable } : {}),
      },
    });
    this.chats.set(id, { conversation, inbox, query, pending, timer: null });
    void this.pump(id);
    this.emit(id, true);
    return { id };
  }

  send(id: string, text: string): void {
    const chat = this.chats.get(id);
    const message = text.trim();
    if (!chat || !message) return;
    chat.conversation.you(message);
    chat.inbox.push(message);
    this.emit(id, true);
  }

  answer(id: string, permissionId: string, allow: boolean): void {
    const chat = this.chats.get(id);
    const resolve = chat?.pending.get(permissionId);
    if (!chat || !resolve) return;
    chat.pending.delete(permissionId);
    chat.conversation.answered(permissionId, allow);
    resolve(allow ? { behavior: "allow" } : { behavior: "deny", message: DENIED });
    this.emit(id, true);
  }

  async interrupt(id: string): Promise<void> {
    const chat = this.chats.get(id);
    if (!chat) return;
    for (const pid of [...chat.pending.keys()]) this.answer(id, pid, false);
    await chat.query.interrupt().catch(() => undefined);
    chat.conversation.note("Stopped.");
    this.emit(id, true);
  }

  close(id: string): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    for (const resolve of chat.pending.values()) resolve({ behavior: "deny", message: DENIED });
    chat.inbox.close();
    try { chat.query.close(); } catch { /* already ended */ }
    chat.conversation.ended();
    this.emit(id, true);
    this.forget(id);
  }

  closeAll(): void {
    for (const id of [...this.chats.keys()]) this.close(id);
  }

  list(): ChatState[] {
    return [...this.chats.values()].map((c) => c.conversation.state());
  }

  /** Claude asks to use a tool: the window answers (or the request is withdrawn). */
  private ask(id: string, tool: string, input: unknown, signal: AbortSignal): Promise<Permission> {
    const chat = this.chats.get(id);
    if (!chat) return Promise.resolve({ behavior: "deny", message: DENIED });
    const pid = randomUUID();
    return new Promise((resolve) => {
      chat.pending.set(pid, resolve);
      chat.conversation.ask(pid, tool, input);
      this.emit(id, true);
      signal.addEventListener("abort", () => {
        if (chat.pending.delete(pid)) { chat.conversation.answered(pid, false); resolve({ behavior: "deny", message: DENIED }); this.emit(id, true); }
      }, { once: true });
    });
  }

  private async pump(id: string): Promise<void> {
    const chat = this.chats.get(id);
    if (!chat) return;
    try {
      for await (const message of chat.query) if (chat.conversation.take(message)) this.emit(id, false);
    } catch (e) {
      chat.conversation.note(`Claude Code stopped: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
    chat.conversation.ended();
    this.emit(id, true);
    this.forget(id);
  }

  /** A chat ends: its last state is kept to continue it. */
  private forget(id: string): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    this.ended.set(id, chat.conversation.state());
    this.chats.delete(id);
  }

  /** Sends the chat's state, at most every `throttle` ms while it streams (`now`: at once). */
  private emit(id: string, now: boolean): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    if (now || this.throttle <= 0) {
      if (chat.timer) { clearTimeout(chat.timer); chat.timer = null; }
      this.publish(chat.conversation.state());
      return;
    }
    if (chat.timer) return;
    chat.timer = setTimeout(() => { chat.timer = null; this.publish(chat.conversation.state()); }, this.throttle);
  }
}
