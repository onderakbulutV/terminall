import { useShallow } from "zustand/react/shallow";
import { TabClose } from "../components/TabStrip";
import { ToMiddleIcon } from "../components/icons";
import { tabLook } from "../components/tabLook";
import { useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { isPanelOnly, useTabs, type Tab } from "../store/tabs";
import { SideChatButton, SideNewChatButton } from "./SideChatButton";
import { setTabDragImage, TAB_DRAG_TYPE, useTabDrag } from "./tabDrag";

/** The side panel's own strip: its tabs (choose one to show it, close it, or drag it to the middle), then a new chat
 *  of its own, the chat of the terminal in the middle and Show in the middle for the one shown (the title bar's button hides the panel). Source control stays in the side panel, so it can't go to the
 *  middle. */
export function SideTabBar() {
  const tabs = useTabs(useShallow((s) => s.sideTabs.map((id) => s.tabs.find((t) => t.id === id)).filter((t): t is Tab => Boolean(t))));
  const shown = useTabs((s) => s.sideId);
  const focused = useTabs((s) => s.sideFocused);
  const rows = useDashboard((s) => s.state?.sessions);
  const tabIds = useTabs(useShallow((s) => s.tabs.map((t) => t.id)));
  const chats = useChats((s) => s.chats);
  const dragging = useTabDrag((s) => s.dragging);
  const action = "grid size-7 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright";
  const current = tabs.find((t) => t.id === shown);

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-bar">
      <div role="tablist" aria-label="Side panel tabs" className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          const { label, icon, hint } = tabLook(tab, rows, chats, tabIds);
          const on = tab.id === shown;
          const movable = !isPanelOnly(tab.id);
          return (
            <div key={tab.id} draggable={movable}
              onDragStart={(e) => {
                e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
                e.dataTransfer.effectAllowed = "move";
                setTabDragImage(e, e.currentTarget, label);
                useTabDrag.getState().set(tab.id);
              }}
              onDragEnd={() => useTabDrag.getState().set(null)}
              className={`group flex max-w-56 min-w-0 items-center border-r border-border border-t-2 text-xs ${dragging === tab.id ? "opacity-40" : ""} ${
                on ? `${focused ? "border-t-accent text-bright" : "border-t-border-focus text-text"} bg-bg` : "border-t-transparent text-muted hover:text-bright"}`}>
              <button type="button" role="tab" aria-selected={on} title={hint} onClick={() => useTabs.getState().select(tab.id)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 pr-1 pl-3">
                <span className="shrink-0 text-muted">{icon}</span>
                <span className="truncate">{label}</span>
              </button>
              <TabClose tab={tab} label={label} shown={on} title="Close" />
            </div>
          );
        })}
      </div>
      <span className="flex-1" />
      <div className="flex items-center gap-0.5 pr-1.5">
        <SideNewChatButton className={action} />
        <SideChatButton className={action} />
        {current && !isPanelOnly(current.id) && (
          <button type="button" aria-label="Show in the middle" title="Show in the middle" onClick={() => useTabs.getState().toMiddle(current.id)} className={action}>
            <ToMiddleIcon className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
