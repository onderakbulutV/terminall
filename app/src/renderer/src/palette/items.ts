// Everything the palette can find right now, apart from files, which are looked up as you type.
import { installedNow } from "../agents/installed";
import { shownPlace } from "../panes/shownPlace";
import { useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { goItems, settingsItems } from "./goItems";
import type { PaletteItem } from "./item";
import { chatItems, sessionItems, terminalItems } from "./openItems";
import { startItems } from "./startItems";
import { viewItems } from "./viewItems";

export function paletteItems(): PaletteItem[] {
  const { state } = useDashboard.getState();
  const rows = state?.sessions ?? [];
  return [
    ...startItems(shownPlace(), useWorkspaces.getState().workspaces, state?.home ?? "", installedNow()),
    ...goItems(),
    ...viewItems(),
    ...sessionItems(rows),
    ...chatItems(Object.values(useChats.getState().chats)),
    ...terminalItems(useTabs.getState().tabs, rows),
    ...settingsItems(),
  ];
}
