import { useState, type DragEvent, type ReactNode } from "react";
import { SideIcon } from "../components/icons";
import { ResizeHandle } from "../components/ResizeHandle";
import { useLayout } from "../store/layout";
import { activeTab, fitsSide, sideTab, terminalTabs, useTabs } from "../store/tabs";
import { TAB_DRAG_TYPE, useTabDrag } from "./tabDrag";
import { SideTabBar } from "./SideTabBar";
import { TabView } from "./TabView";
import { useShownWidths } from "./PaneRow";
import { dragBounds, MIDDLE_MIN, SIDE } from "./widths";

/** The middle of the window and, while it is shown, the side panel on its right (its tab, or how to put one there)
 *  with a divider to drag. Every terminal keeps its view (and scrollback) while another tab is shown. */
export function Panes({ empty }: { empty: ReactNode }) {
  const tabs = useTabs((s) => s.tabs);
  const shown = useTabs((s) => activeTab(s));
  const side = useTabs((s) => sideTab(s));
  const sideOpen = useTabs((s) => s.sideOpen);
  return (
    <main className="relative flex min-h-0 flex-1">
      <div className="relative min-w-0 flex-1" onFocusCapture={() => useTabs.getState().focusSide(false)}
        onPointerDownCapture={() => useTabs.getState().focusSide(false)}>
        {terminalTabs(tabs).filter((t) => t.id !== side?.id).map((tab) => <TabView key={tab.id} tab={tab} active={shown?.id === tab.id} />)}
        {shown && shown.kind !== "terminal" && <TabView key={shown.id} tab={shown} active />}
        {!shown && empty}
        <DropTarget area="middle" />
      </div>
      {sideOpen && (
        <>
          <SideDivider />
            <SidePanel key={side?.id ?? ""}>
              {side ? <TabView tab={side} active /> : <EmptySide />}
            </SidePanel>
        </>
      )}
    </main>
  );
}

/** The side panel: its own strip (its tabs, the chat button for the terminal in the middle), then the tab's contents. */
function SidePanel({ children }: { children: ReactNode }) {
  const width = useShownWidths().side;
  return (
    <section aria-label="Side panel" style={{ width }} onFocusCapture={() => useTabs.getState().focusSide(true)}
      onPointerDownCapture={() => useTabs.getState().focusSide(true)} className="relative flex min-w-0 shrink-0 flex-col">
      <SideTabBar />                                {/* also when empty: its chat button opens a chat here */}
      <div className="relative min-h-0 flex-1">
        {children}
        <DropTarget area="side" />
      </div>
    </section>
  );
}

/** The side panel with no tab in it: how to put one there. */
function EmptySide() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg px-8 text-center">
      <SideIcon className="size-8 text-faint" />
      <p className="max-w-64 text-body text-muted">Drag a tab here, right-click a tab and choose Open to the side, or show the terminal in the middle as a chat with the chat button above.</p>
    </div>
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

/** Where a dragged tab lands in an area: "split" opens it to the side, "here" shows it in the area itself. */
type Landing = "split" | "here" | null;

/** How far right in the middle a tab must be dragged to open it to the side (as a share of the middle's width). */
const SPLIT_FROM = 0.6;

/** While a tab is dragged, the area it would take is shaded as you move over it: the right of the middle opens it to
 *  the side (shaded as wide as the panel will be), the side panel takes it beside its own tabs, and a side panel's tab
 *  comes back anywhere in the middle. A tab that needs the middle's room (fitsSide) can't go to the side. Nothing is
 *  drawn where it can't land. */
function DropTarget({ area }: { area: "middle" | "side" }) {
  const dragging = useTabDrag((s) => s.dragging);
  const fromSide = useTabs((s) => Boolean(dragging && s.sideTabs.includes(dragging)));
  const fits = useTabs((s) => { const t = s.tabs.find((x) => x.id === dragging); return Boolean(t && fitsSide(t)); });
  const sideWidth = useLayout((s) => s.sideWidth);
  const [landing, setLanding] = useState<{ at: Landing; width: number }>({ at: null, width: 0 });
  if (!dragging || (area === "side" && (fromSide || !fits)) || (area === "middle" && !fromSide && !fits)) return null;

  const pick = (e: DragEvent<HTMLDivElement>): Landing => {
    if (area === "side" || fromSide) return "here";
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientX > box.left + box.width * SPLIT_FROM ? "split" : null;
  };
  const over = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    const at = pick(e);
    if (at) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }
    // the panel takes its width, leaving the middle its room
    const width = Math.min(sideWidth, e.currentTarget.clientWidth - MIDDLE_MIN);
    if (at !== landing.at || width !== landing.width) setLanding({ at, width });
  };
  const drop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const moved = e.dataTransfer.getData(TAB_DRAG_TYPE) || dragging;
    const tabs = useTabs.getState();
    if (landing.at && fromSide && area === "middle") tabs.toMiddle(moved);
    else if (landing.at) tabs.openToSide(moved);
    setLanding({ at: null, width: 0 });
    useTabDrag.getState().set(null);
  };
  const leave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setLanding((l) => ({ ...l, at: null }));
  };
  const shade = landing.at === "split" ? { width: Math.max(0, landing.width - 8) } : { left: 4 };
  return (
    <div onDragOver={over} onDrop={drop} onDragLeave={leave} className="absolute inset-0 z-30">
      <div aria-hidden style={shade}
        className={`pointer-events-none absolute inset-y-1 right-1 rounded-lg bg-accent/12 ring-1 ring-accent/45 ring-inset transition-[opacity,width] duration-150 ease-out ${
          landing.at ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}
