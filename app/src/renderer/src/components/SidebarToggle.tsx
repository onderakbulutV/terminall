import { useShownWidths } from "../panes/PaneRow";
import { useLayout } from "../store/layout";
import { useTabs } from "../store/tabs";
import { SideIcon, SidebarIcon } from "./icons";

/** Shows or hides the sidebar (⌘B). */
export function SidebarToggle() {
  const sidebar = useLayout((s) => s.sidebar);
  const toggle = useLayout((s) => s.toggleSidebar);
  return (
    <button type="button" onClick={toggle} aria-pressed={sidebar} aria-label={sidebar ? "Hide the sidebar" : "Show the sidebar"}
      title={`${sidebar ? "Hide" : "Show"} the sidebar (⌘B)`}
      className="no-drag grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-row-hover hover:text-bright">
      <SidebarIcon className="size-4" />
    </button>
  );
}

/** Shows or hides the side panel on the right (⌥⌘B); hidden, it keeps its tab. The sidebar button's mirror. */
export function SidePanelToggle() {
  const open = useTabs((s) => s.sideOpen);
  return (
    <button type="button" onClick={() => useTabs.getState().toggleSide()} aria-pressed={open}
      aria-label={open ? "Hide the side panel" : "Show the side panel"} title={`${open ? "Hide" : "Show"} the side panel (⌥⌘B)`}
      className="no-drag mx-2 grid size-7 shrink-0 cursor-pointer place-items-center self-center rounded-md text-muted hover:bg-row-hover hover:text-bright">
      <SideIcon className="size-4" />
    </button>
  );
}

/** The activity bar's width, and the sidebar's divider. */
const ACTIVITY_BAR = 48;
const DIVIDER = 1;

/** The top-left corner: the window's own buttons (close, minimise, zoom; hidden in full screen), the app's name, then
 *  the sidebar button. With the sidebar open it is as wide as the activity bar, the sidebar and its divider together,
 *  so the tabs start where the middle does, however wide the sidebar is dragged. */
export function WindowCorner() {
  const fullScreen = useLayout((s) => s.fullScreen);
  const sidebar = useShownWidths().sidebar;
  return (
    <div style={sidebar ? { width: ACTIVITY_BAR + sidebar + DIVIDER } : undefined}
      className={`flex shrink-0 items-center gap-1.5 border-r border-border ${fullScreen ? "pl-4" : "pl-[88px]"} ${
      sidebar ? "" : "pr-2"}`}>
      <span className="text-[13px] font-semibold tracking-tight text-bright select-none">terminALL</span>
      <SidebarToggle />
    </div>
  );
}
