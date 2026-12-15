import type { ReactNode } from "react";
import { ResizeHandle } from "../components/ResizeHandle";
import { useLayout } from "../store/layout";
import { activeTab, terminalTabs, useTabs } from "../store/tabs";
import { SideContent } from "./SideViews";
import { TabView } from "./TabView";
import { useShownWidths } from "./PaneRow";
import { dragBounds, SIDE } from "./widths";

/** The middle of the window and, while it is shown, the side panel on its right (the view its icons in the title bar
 *  chose) with a divider to drag. Every terminal keeps its view (and scrollback) while another tab is shown. */
export function Panes({ empty }: { empty: ReactNode }) {
  const tabs = useTabs((s) => s.tabs);
  const shown = useTabs((s) => activeTab(s));
  const sideOpen = useTabs((s) => s.sideOpen);
  return (
    <main className="relative flex min-h-0 flex-1">
      <div className="relative min-w-0 flex-1" onFocusCapture={() => useTabs.getState().focusSide(false)}
        onPointerDownCapture={() => useTabs.getState().focusSide(false)}>
        {terminalTabs(tabs).map((tab) => <TabView key={tab.id} tab={tab} active={shown?.id === tab.id} />)}
        {shown && shown.kind !== "terminal" && <TabView key={shown.id} tab={shown} active />}
        {!shown && empty}
      </div>
      {sideOpen && (
        <>
          <SideDivider />
          <SidePanel><SideContent /></SidePanel>
        </>
      )}
    </main>
  );
}

/** The side panel: the view chosen with its icons, which sit in the title bar above it (SideHeader). */
function SidePanel({ children }: { children: ReactNode }) {
  const width = useShownWidths().side;
  return (
    <section aria-label="Side panel" style={{ width }} onFocusCapture={() => useTabs.getState().focusSide(true)}
      onPointerDownCapture={() => useTabs.getState().focusSide(true)} className="relative flex min-w-0 shrink-0 flex-col">
      <div className="relative min-h-0 flex-1">{children}</div>
    </section>
  );
}

/** The line between the middle and the side panel: it changes the panel's width (kept between launches). */
function SideDivider() {
  const shown = useShownWidths();
  return (
    <ResizeHandle label="Drag to resize the side panel" width={shown.side} bounds={dragBounds("side", shown.room, shown)}
      initial={SIDE.initial} grows="ArrowLeft" onWidth={(width) => useLayout.getState().setSideWidth(width)} />
  );
}
