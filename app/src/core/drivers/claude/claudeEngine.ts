// Claude Code through its SDK: one query per chat, fed your messages one after another, asking the window before
// Claude uses a tool that needs it. The SDK is reached through `loadQuery`, so the tests run without it.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AgentDriver, DriverFactory, DriverHost, DriverStart } from "@shared/agentHost";
import { permissionDetail, toolLabel, toolSummary } from "../toolText";
import { ClaudeReader } from "./claudeReader";
import { problemText } from "@shared/problems";
import { signInMessage } from "@shared/agentAccounts";
import { authFailure } from "../../agent/accounts";

/** What a running query offers (the SDK's Query, as far as chats use it). */
export interface ClaudeQuery extends AsyncIterable<unknown> {
  interrupt(): Promise<unknown>;
  close(): void;
}

/** The SDK's query, loaded when the first session starts. */
export const loadClaudeSdk = async <T = StartQuery>(): Promise<T> => (await import("@anthropic-ai/claude-agent-sdk")).query as unknown as T;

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

class ClaudeEngine implements AgentDriver {
  private readonly inbox = new Inbox();
  private readonly pending = new Map<string, (p: Permission) => void>();
  private readonly reader: ClaudeReader;
  private query!: ClaudeQuery;
  private inTurn = false;                                    // from a message sent until its result

  constructor(private readonly host: DriverHost, private readonly label: (tool: string) => string) {
    this.reader = new ClaudeReader((e) => host.emit(e), host.root, label);
  }

  run(start: StartQuery, options: Record<string, unknown>): void {
    this.query = start({
      prompt: this.inbox,
      options: { ...options, canUseTool: (tool: string, input: unknown, asked: { signal: AbortSignal; description?: string }) => this.ask(tool, input, asked) },
    });
    void this.pump();
  }

  send(text: string): void {
    this.inTurn = true;
    this.inbox.push(text);
  }

  /** Claude Code reads its input while it works: the words join the turn under way. */
  steer(text: string): Promise<boolean> {
    if (!this.inTurn) return Promise.resolve(false);
    this.inbox.push(text);
    return Promise.resolve(true);
  }

  answer(permissionId: string, allow: boolean, why = DENIED): void {
    const resolve = this.pending.get(permissionId);
    if (!resolve) return;
    this.pending.delete(permissionId);
    this.host.emit({ type: "permission.answered", id: permissionId, allowed: allow });
    resolve(allow ? { behavior: "allow" } : { behavior: "deny", message: why });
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
  private ask(tool: string, input: unknown, { signal, description }: { signal: AbortSignal; description?: string }): Promise<Permission> {
    const { root } = this.host;
    const id = randomUUID();
    const action = { kind: "tool" as const, name: tool, input: typeof input === "object" && input !== null ? input as Record<string, unknown> : {},
      ...(description ? { description } : {}) };
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.host.emit({ type: "permission", id, tool: this.label(tool), summary: toolSummary(tool, input, root), detail: permissionDetail(tool, input, root), action });
      signal.addEventListener("abort", () => {
        if (this.pending.delete(id)) { this.host.emit({ type: "permission.answered", id, allowed: false }); resolve({ behavior: "deny", message: DENIED }); }
      }, { once: true });
    });
  }

  private async pump(): Promise<void> {
    try {
      for await (const message of this.query) {
        if ((message as { type?: unknown }).type === "result") this.inTurn = false;
        this.reader.take(message);
      }
    } catch (e) {
      if (authFailure(e)) this.host.emit({ type: "note", text: signInMessage("claude"), tone: "error", signIn: "claude" });
      else this.host.emit({ type: "note", text: `Claude Code stopped: ${problemText(e)}`, tone: "error" });
    }
    this.host.emit({ type: "ended" });
  }
}

export interface ClaudeOptions {
  /** Claude Code's executable ("" the SDK's own). */
  executable?: string;
  /** More options for a session in this folder (terminALL's own tools, or a background run's limits). */
  extra?: (cwd: string, start: DriverStart) => Promise<Record<string, unknown>>;
  label?: (tool: string) => string;
}

/** Starts Claude Code sessions in the folder, with every tool that needs it asked first through the host. */
export function claudeEngine(loadQuery: () => Promise<StartQuery>, { executable = "", extra = async () => ({}), label = toolLabel }: ClaudeOptions = {}): DriverFactory {
  return async (start, host) => {
    const run = await loadQuery();
    const more = await extra(start.cwd, start);
    const engine = new ClaudeEngine(host, label);
    engine.run(run, {
      cwd: start.cwd,
      ...(start.model ? { model: start.model } : {}),
      ...(start.resume ? { resume: start.resume } : {}),
      ...(start.effort ? { effort: start.effort } : {}),
      permissionMode: "default",
      includePartialMessages: true,
      systemPrompt: { type: "preset", preset: "claude_code" },
      ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
      ...more,
      // Claude Code reads the project's settings, tool servers and skills from an empty folder instead; CLAUDE.md stays
      ...(start.withoutProject ? { projectConfigRoot: mkdtempSync(join(tmpdir(), "terminall-no-project-")) } : {}),
    });
    return engine;
  };
}
