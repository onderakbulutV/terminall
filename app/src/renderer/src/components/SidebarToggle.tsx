import { useLayout } from "../store/layout";
import { SidebarIcon } from "./icons";

/** Shows or hides the sidebar (⌘B). It sits right after the window buttons, on their line. */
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

/** Room for the window's own buttons (close, minimise, zoom) at the top left. */
export const WINDOW_BUTTONS = "pl-[84px]";
