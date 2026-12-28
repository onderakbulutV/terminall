// The tabs as they were when the app last closed, so it opens with them again: each terminal in its folder (with the
// Claude Code or Codex session in it continued by its id), the chats, the order, the tab shown and the side panel.
import { isAgentId } from "./agents";
import { RESUME_ID, type Agent } from "./terminal";

export const TabLayoutChannel = { load: "tabs:load", save: "tabs:save" } as const;

export type SavedTab =
  | { kind: "overview" }
  | { kind: "terminal"; name: string; workspace?: string; cwd?: string; agent?: Agent; resume?: string }
  | { kind: "chat"; chat: string };

export interface SavedTabs {
  tabs: SavedTab[];
  /** Places in `tabs`: the one shown in the middle, and the tab the side panel showed when it still had tabs (now
   *  always null; an older save's opens in the middle). */
  active: number | null;
  side: number | null;
  sideOpen: boolean;
  /** What the side panel shows, and its own chat (both left out by older saves). */
  sideView?: "chat" | "session" | "files" | "git";
  sideChat?: string;
}

export interface TabLayoutApi {
  /** The tabs as they were, once per page (null: nothing to bring back). */
  load(): Promise<SavedTabs | null>;
  save(layout: SavedTabs): void;
}

const MAX_TABS = 40;
const text = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const place = (v: unknown, count: number): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < count ? (v as number) : null);

/** The layout as the app keeps it, whatever the file or the window sent: known tab kinds only, absolute folders,
 *  ids safe to type, places that exist. */
export function cleanTabLayout(raw: unknown): SavedTabs | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const tabs: SavedTab[] = [];
  for (const item of (Array.isArray(r.tabs) ? r.tabs : []).slice(0, MAX_TABS)) {
    if (typeof item !== "object" || item === null) continue;
    const t = item as Record<string, unknown>;
    if (t.kind === "overview") tabs.push({ kind: "overview" });
    else if (t.kind === "chat" && text(t.chat)) tabs.push({ kind: "chat", chat: text(t.chat) });
    else if (t.kind === "terminal") {
      const cwd = text(t.cwd, 4096);
      const agent = isAgentId(t.agent) ? t.agent : undefined;
      const resume = agent && RESUME_ID.test(text(t.resume)) ? text(t.resume) : undefined;
      tabs.push({ kind: "terminal", name: text(t.name, 120), ...(text(t.workspace, 64) ? { workspace: text(t.workspace, 64) } : {}),
        ...(cwd.startsWith("/") ? { cwd } : {}), ...(agent ? { agent } : {}), ...(resume ? { resume } : {}) });
    }
  }
  const side = place(r.side, tabs.length);
  const active = place(r.active, tabs.length);
  const sideView = r.sideView === "chat" || r.sideView === "session" || r.sideView === "files" || r.sideView === "git" ? r.sideView : undefined;
  const sideChat = text(r.sideChat);
  return { tabs, active: active === side ? null : active, side, sideOpen: r.sideOpen === true && (side !== null || sideView !== undefined),
    ...(sideView ? { sideView } : {}), ...(sideChat ? { sideChat } : {}) };
}
