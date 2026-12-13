// The window's chats: each runs an agent (Claude Code or Codex) through its engine in a folder, and the window gets
// its state as it changes. The service knows chats, not agents: each agent's engine is given to it.
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ChatAgent, ChatStart, ChatState } from "@shared/chat";
import { Conversation } from "./conversation";
import type { ChatEngine, EngineFactory } from "./engine";

interface Chat {
  conversation: Conversation;
  engine: ChatEngine | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const NAMES: Record<ChatAgent, string> = { claude: "Claude Code", codex: "Codex" };
const isFolder = (p: string) => { try { return isAbsolute(p) && existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };

export class ChatService {
  private readonly chats = new Map<string, Chat>();
  /** Chats that ended, as they ended (to continue them with their conversation). */
  private readonly ended = new Map<string, ChatState>();

  constructor(
    private readonly engines: Record<ChatAgent, EngineFactory>,
    private readonly publish: (state: ChatState) => void,
    /** ms between two states sent while an agent streams (the last one always goes). */
    private readonly throttle = 50,
  ) {}

  async start(options: ChatStart): Promise<{ id: string } | { error: string }> {
    const factory = this.engines[options.agent];
    if (!factory) return { error: "That agent can't chat here." };
    if (!isFolder(options.cwd)) return { error: "That folder can't be opened." };
    const id = randomUUID();
    const earlier = options.from ? this.ended.get(options.from) : undefined;
    const conversation = new Conversation(id, options.agent, options.cwd, options.model ?? earlier?.model ?? "", earlier?.items ?? []);
    if (earlier) conversation.note("Continued.");
    const chat: Chat = { conversation, engine: null, timer: null };
    this.chats.set(id, chat);
    try {
      chat.engine = await factory({ cwd: options.cwd, model: options.model, resume: options.resume }, {
        conversation,
        changed: (now) => this.emit(id, now),
        ended: () => this.finish(id),
      });
    } catch (e) {
      this.chats.delete(id);
      return { error: `${NAMES[options.agent]} couldn't start: ${e instanceof Error ? e.message : String(e)}` };
    }
    this.emit(id, true);
    return { id };
  }

  send(id: string, text: string): void {
    const chat = this.chats.get(id);
    const message = text.trim();
    if (!chat?.engine || !message) return;
    chat.conversation.you(message);
    chat.engine.send(message);
    this.emit(id, true);
  }

  answer(id: string, permissionId: string, allow: boolean): void {
    this.chats.get(id)?.engine?.answer(permissionId, allow);
  }

  async interrupt(id: string): Promise<void> {
    const chat = this.chats.get(id);
    if (!chat?.engine) return;
    await chat.engine.interrupt();
    chat.conversation.note("Stopped.");
    this.emit(id, true);
  }

  close(id: string): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    chat.engine?.close();
    this.finish(id);
  }

  closeAll(): void {
    for (const id of [...this.chats.keys()]) this.close(id);
  }

  list(): ChatState[] {
    return [...this.chats.values()].map((c) => c.conversation.state());
  }

  /** A chat ends: the window hears it, and its last state is kept to continue it. */
  private finish(id: string): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    chat.conversation.ended();
    this.emit(id, true);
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
