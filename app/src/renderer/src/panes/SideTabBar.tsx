import { closeTab } from "../components/TabStrip";
import { CloseIcon, SideIcon, ToMiddleIcon } from "../components/icons";
import { tabLook } from "../components/tabLook";
import { useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { isPanelOnly, useTabs, type Tab } from "../store/tabs";
import { setTabDragImage, TAB_DRAG_TYPE, useTabDrag } from "./tabDrag";

/** The side panel's own strip, above what it shows: its tab (close it, or drag it to the middle), then Show in the
 *  middle and Hide the side panel. Source control stays in the side panel, so it has no way to the middle. */
export function SideTabBar({ tab }: { tab: Tab }) {
  const rows = useDashboard((s) => s.state?.sessions);
  const chats = useChats((s) => s.chats);
  const focused = useTabs((s) => s.sideFocused);
  const dragging = useTabDrag((s) => s.dragging);
  const { label, icon } = tabLook(tab, rows, chats);
  const movable = !isPanelOnly(tab.id);
  const action = "grid size-7 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright";
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-bar">
      <div role="tablist" aria-label="Side panel tabs" className="flex min-w-0 items-stretch">
        <div draggable={movable}
          onDragStart={(e) => {
            e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
            e.dataTransfer.effectAllowed = "move";
            setTabDragImage(e, e.currentTarget, label);
            useTabDrag.getState().set(tab.id);
          }}
          onDragEnd={() => useTabDrag.getState().set(null)}
          className={`group flex max-w-64 min-w-0 items-center border-t-2 border-r border-r-border bg-bg text-xs ${
            focused ? "border-t-accent text-bright" : "border-t-border-focus text-text"} ${dragging === tab.id ? "opacity-40" : ""}`}>
          <span role="tab" aria-selected title={label} className="flex min-w-0 items-center gap-2 pr-1 pl-3">
            <span className="shrink-0 text-muted">{icon}</span>
            <span className="truncate">{label}</span>
          </span>
          <button type="button" aria-label={`Close ${label}`} title="Close" onClick={() => void closeTab(tab)}
            className="mr-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright">
            <CloseIcon />
          </button>
        </div>
      </div>
      <span className="flex-1" />
      <div className="flex items-center gap-0.5 pr-1.5">
        {movable && (
          <button type="button" aria-label="Show in the middle" title="Show in the middle" onClick={() => useTabs.getState().toMiddle(tab.id)} className={action}>
            <ToMiddleIcon className="size-4" />
          </button>
        )}
        <button type="button" aria-label="Hide the side panel" title="Hide the side panel (⌥⌘B)" onClick={() => useTabs.getState().setSideOpen(false)} className={action}>
          <SideIcon className="size-4" />
        </button>
      </div>
    </div>
  );
}
