import { useLayout } from "../store/layout";
import { SidebarIcon } from "./icons";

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

/** The top-left corner: the window's own buttons (close, minimise, zoom; hidden in full screen), the app's name, then
 *  the sidebar button. With the sidebar open it is as wide as the activity bar and the sidebar together, so the tabs
 *  start where the middle does. */
export function WindowCorner() {
  const fullScreen = useLayout((s) => s.fullScreen);
  const sidebar = useLayout((s) => s.sidebar);
  return (
    <div className={`flex shrink-0 items-center gap-1.5 border-r border-border ${fullScreen ? "pl-4" : "pl-[88px]"} ${
      sidebar ? "w-[336px]" : "pr-2"}`}>
      <span className="text-[13px] font-semibold tracking-tight text-bright select-none">terminALL</span>
      <SidebarToggle />
    </div>
  );
}
