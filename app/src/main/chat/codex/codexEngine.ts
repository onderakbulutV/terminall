// Codex through its SDK: one thread per chat, one turn per message (your next message waits for the turn before it).
// Codex asks nothing: it works in its sandbox, where it can change files in the chat's folder and can't reach the
// network. The SDK is reached through `loadCodex`, so the tests run without it.
import type { ChatEngine, EngineFactory, EngineHost } from "../engine";
import { CodexReader } from "./codexReader";

export interface CodexThread {
  readonly id: string | null;
  runStreamed(input: string, options?: { signal?: AbortSignal }): Promise<{ events: AsyncIterable<unknown> }>;
}

export interface CodexClient {
  startThread(options: Record<string, unknown>): CodexThread;
  resumeThread(id: string, options: Record<string, unknown>): CodexThread;
}

export type MakeCodex = (options: Record<string, unknown>) => CodexClient;

export const SANDBOX_NOTE = "Codex works in its sandbox here: it can change files in this folder and can't reach the network.";

class CodexEngine implements ChatEngine {
  private readonly queue: string[] = [];
  private readonly reader: CodexReader;
  private running = false;
  private closed = false;
  private abort: AbortController | null = null;

  constructor(private readonly thread: CodexThread, private readonly host: EngineHost) {
    this.reader = new CodexReader(host.conversation);
  }

  send(text: string): void {
    this.queue.push(text);
    void this.next();
  }

  answer(): void {}                                       // Codex asks nothing in its sandbox

  async interrupt(): Promise<void> {
    this.queue.length = 0;
    this.abort?.abort();
  }

  close(): void {
    this.closed = true;
    void this.interrupt();
  }

  /** Runs the next message's turn, once the one before it is over. */
  private async next(): Promise<void> {
    if (this.running || this.closed) return;
    const text = this.queue.shift();
    if (text === undefined) return;
    this.running = true;
    const abort = new AbortController();
    this.abort = abort;
    const c = this.host.conversation;
    try {
      const { events } = await this.thread.runStreamed(text, { signal: abort.signal });
      for await (const event of events) if (this.reader.take(event)) this.host.changed(false);
    } catch (e) {
      if (!abort.signal.aborted) c.note(`Codex stopped: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
    this.running = false;
    this.abort = null;
    c.started(this.thread.id ?? "");
    if (!this.queue.length) c.idle();
    this.host.changed(true);
    void this.next();
  }
}

/** Starts Codex chats in the folder, in Codex's sandbox. */
export function codexEngine(loadCodex: () => Promise<MakeCodex>, executable = ""): EngineFactory {
  return async (start, host) => {
    const make = await loadCodex();
    const codex = make(executable ? { codexPathOverride: executable } : {});
    const options = {
      workingDirectory: start.cwd,
      skipGitRepoCheck: true,
      sandboxMode: "workspace-write",
      approvalPolicy: "never",
      networkAccessEnabled: false,
      ...(start.model ? { model: start.model } : {}),
    };
    const thread = start.resume ? codex.resumeThread(start.resume, options) : codex.startThread(options);
    if (!start.resume) host.conversation.note(SANDBOX_NOTE);
    return new CodexEngine(thread, host);
  };
}
