import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLayout } from "../store/layout";
import { useTabs } from "../store/tabs";
import { fitWidths, type Widths } from "./widths";

interface Shown extends Widths {
  /** The row's width: the sidebar, the middle and the side panel together. */
  room: number;
}

const ShownWidths = createContext<Shown>({ sidebar: 0, side: 0, room: 0 });

/** The widths the sidebar and the side panel are drawn at now. */
export function useShownWidths(): Shown {
  return useContext(ShownWidths);
}

/** The window's panes: `top` (the window's top line) and the row right of the activity bar, which holds `children`.
 *  The row measures its own width as the window changes and fits the sidebar's and the side panel's chosen widths into
 *  it, so a narrower window narrows the panes instead of squeezing the middle. Both read the widths drawn. */
export function PaneRow({ top, left, children }: { top: ReactNode; left: ReactNode; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const sidebar = useLayout((s) => (s.sidebar ? s.sidebarWidth : 0));
  const sideOpen = useTabs((s) => s.sideOpen);
  const sideWidth = useLayout((s) => s.sideWidth);

  useLayoutEffect(() => {
    const box = row.current;
    if (!box) return;
    setRoom(box.clientWidth);
    const watch = new ResizeObserver(([entry]) => setRoom(Math.round(entry.contentRect.width)));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const chosen = { sidebar, side: sideOpen ? sideWidth : 0 };
  // before the first measure, draw the chosen widths
  const shown = room > 0 ? fitWidths(room, chosen) : chosen;
  return (
    <ShownWidths.Provider value={{ ...shown, room }}>
      {top}
      <div className="flex min-h-0 flex-1">
        {left}
        <div ref={row} className="flex min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </ShownWidths.Provider>
  );
}
