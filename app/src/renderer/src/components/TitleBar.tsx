import { usePalette } from "../store/palette";
import { useLayout } from "../store/layout";
import { SidebarIcon } from "./icons";

/** The window's top strip: room for the window buttons, the sidebar switch and search. Dragging it moves the
 *  window. */
export function TitleBar() {
  const toggleSidebar = useLayout((s) => s.toggleSidebar);
  const sidebar = useLayout((s) => s.sidebar);
  return (
    <header data-window-bar className="drag flex h-9 shrink-0 items-center gap-2 border-b border-border bg-bar pr-3 pl-20">
      <button type="button" onClick={toggleSidebar} aria-pressed={sidebar} aria-label="Show or hide the sidebar"
        title="Show or hide the sidebar (⌘B)"
        className="no-drag grid size-6 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright">
        <SidebarIcon />
      </button>
      <span className="flex-1" />
      <button type="button" onClick={() => usePalette.getState().show()} title="Search sessions, terminals and actions (⌘K)"
        className="no-drag flex h-6 w-72 max-w-[40vw] cursor-pointer items-center gap-2 rounded-md border border-border bg-bg px-2.5 text-xs text-faint hover:border-border-focus hover:text-muted">
        Search sessions, terminals and actions
        <kbd className="ml-auto text-[10px]">⌘K</kbd>
      </button>
      <span className="flex-1" />
      <span className="w-6" />
    </header>
  );
}
