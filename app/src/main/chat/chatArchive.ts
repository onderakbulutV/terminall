// The chats kept between runs of the app (chats.json in its config folder): each one's last state, newest first, so
// the window lists them again after a restart and you can pick any of them up where it stopped.
import { isChatAgent } from "@shared/agents";
import type { ChatItem, ChatState } from "@shared/chat";
import { readText, toJsonText, writeFileAtomic } from "../../core/config/files";

/** Where chats are kept: the service puts a chat whenever something in it settles and removes the ones you drop. */
export interface ChatArchive {
  all(): ChatState[];
  put(state: ChatState): void;
  remove(id: string): void;
  /** Writes what is waiting at once (before the app quits). */
  flush(): void;
}

/** Keeps nothing (tests, and chats with nowhere to go). */
export const noArchive: ChatArchive = { all: () => [], put: () => undefined, remove: () => undefined, flush: () => undefined };

const VERSION = 1;
const ITEM_KINDS = new Set<ChatItem["kind"]>(["you", "reply", "tool", "permission", "note"]);

/** A kept chat as the window may show it, whatever the file holds: it isn't running any more, so it has ended, and
 *  nothing in it is still being written or still waits for an answer. */
export function restoredChat(raw: unknown): ChatState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  if (!text(c.id) || !text(c.cwd) || !isChatAgent(c.agent) || !Array.isArray(c.items)) return null;
  const items = (c.items as unknown[])
    .filter((i): i is ChatItem => typeof i === "object" && i !== null && ITEM_KINDS.has((i as ChatItem).kind) && typeof (i as ChatItem).id === "string")
    .map((i): ChatItem => {
      if (i.kind === "reply" && i.live) return { ...i, live: false };
      if (i.kind === "tool" && i.status === "running") return { ...i, status: "done" };
      if (i.kind === "permission" && !i.answer) return { ...i, answer: "denied" };
      return i;
    });
  return {
    id: text(c.id), agent: c.agent, cwd: text(c.cwd), status: "ended", sessionId: text(c.sessionId), model: text(c.model), items,
    ...(text(c.workspace) ? { workspace: text(c.workspace) } : {}),
  };
}

export class FileChatArchive implements ChatArchive {
  private chats: ChatState[];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly path: string, private readonly limit = 50, private readonly delay = 400) {
    this.chats = this.read();
  }

  all(): ChatState[] {
    return [...this.chats];
  }

  put(state: ChatState): void {
    this.chats = [state, ...this.chats.filter((c) => c.id !== state.id)].slice(0, this.limit);
    this.later();
  }

  remove(id: string): void {
    if (!this.chats.some((c) => c.id === id)) return;
    this.chats = this.chats.filter((c) => c.id !== id);
    this.later();
  }

  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    try {
      writeFileAtomic(this.path, toJsonText({ version: VERSION, chats: this.chats }));
    } catch {
      // the chats stay in memory: the next change tries again
    }
  }

  private later(): void {
    if (this.delay <= 0) { this.flush(); return; }
    this.timer ??= setTimeout(() => this.flush(), this.delay);
  }

  private read(): ChatState[] {
    const text = readText(this.path);
    if (typeof text !== "string") return [];
    try {
      const data = JSON.parse(text) as { chats?: unknown };
      const list = Array.isArray(data.chats) ? data.chats : [];
      return list.map(restoredChat).filter((c): c is ChatState => c !== null).slice(0, this.limit);
    } catch {
      return [];
    }
  }
}
