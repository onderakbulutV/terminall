// Claude Code through its SDK: one query per chat, fed your messages one after another, asking the window before
// Claude uses a tool that needs it. The SDK is reached through `loadQuery`, so the tests run without it.
import { toolLabel } from "./gitTools";
import { randomUUID } from "node:crypto";
import type { ChatEngine, EngineFactory, EngineHost } from "../engine";
import { permissionDetail, toolSummary } from "../toolText";
import { ClaudeReader } from "./claudeReader";
import { problemText } from "@shared/problems";

/** What a running query offers (the SDK's Query, as far as chats use it). */
export interface ClaudeQuery extends AsyncIterable<unknown> {
  interrupt(): Promise<unknown>;
  close(): void;
}

type Permission = { behavior: "allow" } | { behavior: "deny"; message: string };
export type StartQuery = (params: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => ClaudeQuery;

const DENIED = "The user denied this. Ask them what to do instead.";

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

class ClaudeEngine implements ChatEngine {
  private readonly inbox = new Inbox();
  private readonly pending = new Map<string, (p: Permission) => void>();
  private readonly reader: ClaudeReader;
  private query!: ClaudeQuery;

  constructor(private readonly host: EngineHost) {
    this.reader = new ClaudeReader((e) => host.emit(e), host.root);
  }

  run(start: StartQuery, options: Record<string, unknown>): void {
    this.query = start({
      prompt: this.inbox,
      options: { ...options, canUseTool: (tool: string, input: unknown, { signal }: { signal: AbortSignal }) => this.ask(tool, input, signal) },
    });
    void this.pump();
  }

  send(text: string): void {
    this.inbox.push(text);
  }

  answer(permissionId: string, allow: boolean): void {
    const resolve = this.pending.get(permissionId);
    if (!resolve) return;
    this.pending.delete(permissionId);
    this.host.emit({ type: "permission.answered", id: permissionId, allowed: allow });
    resolve(allow ? { behavior: "allow" } : { behavior: "deny", message: DENIED });
  }

  async interrupt(): Promise<void> {
    for (const id of [...this.pending.keys()]) this.answer(id, false);
    await this.query.interrupt().catch(() => undefined);
  }

  close(): void {
    for (const resolve of this.pending.values()) resolve({ behavior: "deny", message: DENIED });
    this.pending.clear();
    this.inbox.close();
    try { this.query.close(); } catch { /* already ended */ }
  }

  /** Claude asks to use a tool: the window answers (or the request is withdrawn). */
  private ask(tool: string, input: unknown, signal: AbortSignal): Promise<Permission> {
    const { root } = this.host;
    const id = randomUUID();
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.host.emit({ type: "permission", id, tool: toolLabel(tool), summary: toolSummary(tool, input, root), detail: permissionDetail(tool, input, root) });
      signal.addEventListener("abort", () => {
        if (this.pending.delete(id)) { this.host.emit({ type: "permission.answered", id, allowed: false }); resolve({ behavior: "deny", message: DENIED }); }
      }, { once: true });
    });
  }

  private async pump(): Promise<void> {
    try {
      for await (const message of this.query) this.reader.take(message);
    } catch (e) {
      this.host.emit({ type: "note", text: `Claude Code stopped: ${problemText(e)}`, tone: "error" });
    }
    this.host.emit({ type: "ended" });
  }
}

/** Starts Claude Code chats: in the folder, with every tool that needs it asked first through the window. `extra`
 *  adds options for the chat's folder (terminALL's own tools). */
export function claudeEngine(loadQuery: () => Promise<StartQuery>, executable = "",
  extra: (cwd: string) => Promise<Record<string, unknown>> = async () => ({})): EngineFactory {
  return async (start, host) => {
    const run = await loadQuery();
    const more = await extra(start.cwd);
    const engine = new ClaudeEngine(host);
    engine.run(run, {
      cwd: start.cwd,
      ...(start.model ? { model: start.model } : {}),
      ...(start.resume ? { resume: start.resume } : {}),
      permissionMode: "default",
      includePartialMessages: true,
      systemPrompt: { type: "preset", preset: "claude_code" },
      ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
      ...more,
    });
    return engine;
  };
}
