// The tabs kept between runs: what to save of them (each terminal's folder and the Claude Code or Codex session in it,
// by the id it continues by; the chats; the order, the tab shown and the side panel), and the steps that open them
// again. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import type { SavedTab, SavedTabs } from "@shared/tabLayout";
import type { Launch } from "@shared/terminal";
import type { Tab } from "../store/tabs";
import { resumeIdOf } from "../sidebar/continueHere";

export interface TabsNow {
  tabs: Tab[];
  activeId: string | null;
  sideOpen: boolean;
  sideView: "chat" | "session" | "files" | "git";
  sideChat: string | null;
}

/** What the window knows of each terminal: the session in it now, how it was opened, and whether a session was seen
 *  in it before (gone now: you quit it, so its shell comes back without it). */
export interface TerminalFacts {
  row(id: string): SessionRow | undefined;
  launch(id: string): Launch;
  seen(id: string): boolean;
}

export function savedTabs(now: TabsNow, facts: TerminalFacts): SavedTabs {
  const kept: { id: string; tab: SavedTab }[] = [];
  for (const tab of now.tabs) {
    const saved = savedTab(tab, facts);
    if (saved) kept.push({ id: tab.id, tab: saved });
  }
  const place = (id: string | null) => { const i = kept.findIndex((k) => k.id === id); return i < 0 ? null : i; };
  return { tabs: kept.map((k) => k.tab), active: place(now.activeId), side: null, sideOpen: now.sideOpen, sideView: now.sideView,
    ...(now.sideChat ? { sideChat: now.sideChat } : {}) };
}

function savedTab(tab: Tab, facts: TerminalFacts): SavedTab | null {
  if (tab.kind === "overview") return { kind: "overview" };
  if (tab.kind === "chat" && tab.chat) return { kind: "chat", chat: tab.chat };
  if (tab.kind !== "terminal") return null;                 // views and followed sessions open again when asked
  const where = tab.workspace ? { workspace: tab.workspace } : {};
  const launch = facts.launch(tab.id);
  const row = facts.row(tab.id);
  if (row) {
    const resume = resumeIdOf(row);
    const cwd = row.cwd || launch.cwd;
    return { kind: "terminal", name: tab.name, ...where, ...(cwd ? { cwd } : {}), agent: row.agent, ...(resume ? { resume } : {}) };
  }
  if (facts.seen(tab.id)) return { kind: "terminal", name: tab.name, ...where, ...(launch.cwd ? { cwd: launch.cwd } : {}) };
  return { kind: "terminal", name: tab.name, ...where, ...(launch.cwd ? { cwd: launch.cwd } : {}),
    ...(launch.agent ? { agent: launch.agent } : {}), ...(launch.resume ? { resume: launch.resume } : {}) };
}

/** How a kept terminal opens again: in its folder, continuing its session (or starting its agent afresh when the
 *  session's id was never known). */
export const launchOf = (tab: Extract<SavedTab, { kind: "terminal" }>): Launch =>
  ({ ...(tab.cwd ? { cwd: tab.cwd } : {}), ...(tab.agent ? { agent: tab.agent } : {}), ...(tab.resume ? { resume: tab.resume } : {}) });
