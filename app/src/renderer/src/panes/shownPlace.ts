import { workspaceOf } from "@shared/workspaces";
import { useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { activeTab, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { terminals } from "../terminal/sessions";
import { newChatPlace } from "./sideChat";

/** The folder the middle's tab works in, if it has one. */
export function shownFolder(): string | undefined {
  const tab = activeTab(useTabs.getState());
  const rows = useDashboard.getState().state?.sessions;
  if (tab?.kind === "file") return tab.file?.root;
  if (tab?.kind === "session") return rows?.find((r) => r.sid === tab.sid)?.cwd;
  if (tab?.kind === "chat" && tab.chat) return useChats.getState().chats[tab.chat]?.cwd;
  if (tab?.kind === "terminal") return rows?.find((r) => r.live && r.terminal === tab.id)?.cwd || terminals.get(tab.id)?.cwd;
  return undefined;
}

export interface Place {
  cwd: string;
  workspace?: string;
}

/** Where something new starts: beside what the middle shows, else in the first workspace, else at home. */
export function shownPlace(): Place {
  const { workspaces } = useWorkspaces.getState();
  const home = useDashboard.getState().state?.home ?? "~";
  const place = newChatPlace(activeTab(useTabs.getState()), shownFolder(), workspaces, home);
  return { cwd: place.cwd, workspace: place.workspace ?? workspaceOf(place.cwd, workspaces)?.id };
}
