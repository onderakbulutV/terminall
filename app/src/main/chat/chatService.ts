// The window's chats: each runs an agent (Claude Code or Codex) through its engine in a folder, and the window gets
// its state as it changes. Chats are kept in the archive, so ended ones (from this run or an earlier one) can be
// picked up again in place. The service knows chats, not agents: each agent's engine is given to it.
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { NotInstalled } from "@shared/agentInstalls";
import type { ChatAgent, ChatStart, ChatStarted, ChatState } from "@shared/chat";
import { noArchive, type ChatArchive } from "./chatArchive";
import { Conversation } from "./conversation";
import type { ChatEngine, EngineFactory } from "./engine";
import { showsAtOnce } from "@shared/agentHost";
import { problemText } from "@shared/problems";

interface Chat {
  conversation: Conversation;
  engine: ChatEngine | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const NAMES: Record<ChatAgent, string> = { claude: "Claude Code", codex: "Codex" };
const isFolder = (p: string) => { try { return isAbsolute(p) && existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };

export class ChatService {
  private readonly chats = new Map<string, Chat>();
  /** Chats that ended, as they ended (to continue them with their conversation), newest first. */
  private readonly ended = new Map<string, ChatState>();

  constructor(
    private readonly engines: Record<ChatAgent, EngineFactory>,
    private readonly publish: (state: ChatState) => void,
    /** ms between two states sent while an agent streams (the last one always goes). */
    private readonly throttle = 50,
    private readonly archive: ChatArchive = noArchive,
  ) {
    for (const chat of archive.all()) this.ended.set(chat.id, chat);       // newest first, as kept
  }

  async start(options: ChatStart): Promise<ChatStarted> {
    const factory = this.engines[options.agent];
    if (!factory) return { error: "That agent can't chat here." };
    if (!isFolder(options.cwd)) return { error: "That folder can't be opened." };
    const earlier = options.from ? this.ended.get(options.from) : undefined;
    if (options.from && (!earlier || this.chats.has(options.from))) return { error: "That chat can't be continued." };
    // a continued chat keeps its id: its tab and its place in the list stay
    const id = earlier?.id ?? randomUUID();
    const conversation = new Conversation(id, options.agent, options.cwd, options.model ?? earlier?.model ?? "", earlier?.items ?? [],
      options.workspace ?? earlier?.workspace ?? "");
    const chat: Chat = { conversation, engine: null, timer: null };
    this.chats.set(id, chat);
    this.ended.delete(id);
    try {
      chat.engine = await factory({ cwd: options.cwd, model: options.model, resume: options.resume ?? (earlier?.sessionId || undefined) }, {
        root: conversation.root,
        emit: (event) => {
          // a driver speaks only for its own chat: a continued chat has the same id but a new driver
          if (this.chats.get(id) !== chat) return;
          if (event.type === "ended") return this.finish(id);
          conversation.apply(event);
          this.emit(id, showsAtOnce(event));
        },
      });
    } catch (e) {
      this.chats.delete(id);
      if (earlier) this.remember(earlier);
      if (e instanceof NotInstalled) return { error: e.message, notInstalled: true };
      return { error: `${NAMES[options.agent]} couldn't start: ${problemText(e)}` };
    }
    if (conversation.state().status === "starting") conversation.idle();   // its engine is ready for your first message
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

  /** Closes a chat if it runs and forgets it. */
  forget(id: string): void {
    const chat = this.chats.get(id);
    if (chat) { chat.engine?.close(); this.chats.delete(id); if (chat.timer) clearTimeout(chat.timer); }
    this.ended.delete(id);
    this.archive.remove(id);
  }

  closeAll(): void {
    for (const id of [...this.chats.keys()]) this.close(id);
    this.archive.flush();
  }

  list(): ChatState[] {
    return [...[...this.chats.values()].map((c) => c.conversation.state()), ...this.ended.values()];
  }

  /** A chat ends: the window hears it, and its last state is kept to continue it. */
  private finish(id: string): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    chat.conversation.ended();
    this.emit(id, true);
    const state = chat.conversation.state();
    this.chats.delete(id);
    this.remember(state);
  }

  /** Puts an ended chat first among the ended ones. */
  private remember(state: ChatState): void {
    const rest = [...this.ended.values()].filter((c) => c.id !== state.id);
    this.ended.clear();
    for (const chat of [state, ...rest]) this.ended.set(chat.id, chat);
  }

  /** Keeps a chat that has something in it (one you never wrote to isn't worth listing again). */
  private keep(state: ChatState): void {
    if (state.items.some((i) => i.kind === "you")) this.archive.put(state);
  }

  /** Sends the chat's state, at most every `throttle` ms while it streams (`now`: at once). */
  private emit(id: string, now: boolean): void {
    const chat = this.chats.get(id);
    if (!chat) return;
    const send = (streamed: boolean) => {
      const state = chat.conversation.state();
      this.publish(state);
      // while an answer streams in, the file isn't rewritten for each piece: it is kept when something happens
      // (your message, a question, the turn ending) and when the app quits
      if (!(streamed && state.status === "working")) this.keep(state);
    };
    if (now || this.throttle <= 0) {
      if (chat.timer) { clearTimeout(chat.timer); chat.timer = null; }
      send(false);
      return;
    }
    if (chat.timer) return;
    chat.timer = setTimeout(() => { chat.timer = null; send(true); }, this.throttle);
  }
}
