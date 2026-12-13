import { useRef, useState, type DragEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { SIDE_MIN, useLayout } from "../store/layout";
import { activeTab, OVERVIEW_ID, sideTab, terminalTabs, useTabs } from "../store/tabs";
import { PlaceContext } from "./place";
import { TAB_DRAG_TYPE, useTabDrag } from "./tabDrag";
import { TabView } from "./TabView";

/** The room the middle keeps beside the side panel. */
const MIDDLE_MIN = 360;

/** The middle of the window and, when a tab is opened to the side, the side panel on its right with a divider to
 *  drag. Every terminal keeps its view (and scrollback) while another tab is shown. */
export function Panes({ empty }: { empty: ReactNode }) {
  const tabs = useTabs((s) => s.tabs);
  const shown = useTabs((s) => activeTab(s));
  const side = useTabs((s) => sideTab(s));
  const row = useRef<HTMLDivElement>(null);
  return (
    <main ref={row} className="relative flex min-h-0 flex-1">
      <div className="relative min-w-0 flex-1" onFocusCapture={() => useTabs.getState().focusSide(false)}
        onPointerDownCapture={() => useTabs.getState().focusSide(false)}>
        {terminalTabs(tabs).filter((t) => t.id !== side?.id).map((tab) => <TabView key={tab.id} tab={tab} active={shown?.id === tab.id} />)}
        {shown && shown.kind !== "terminal" && <TabView key={shown.id} tab={shown} active />}
        {!shown && empty}
        <DropTarget area="middle" />
      </div>
      {side && (
        <>
          <Divider row={row} />
          <PlaceContext.Provider value="side">
            <SidePanel key={side.id}>
              <TabView tab={side} active />
            </SidePanel>
          </PlaceContext.Provider>
        </>
      )}
    </main>
  );
}

function SidePanel({ children }: { children: ReactNode }) {
  const width = useLayout((s) => s.sideWidth);
  return (
    <section aria-label="Side panel" style={{ width }} onFocusCapture={() => useTabs.getState().focusSide(true)}
      onPointerDownCapture={() => useTabs.getState().focusSide(true)} className="relative min-w-0 shrink-0">
      {children}
      <DropTarget area="side" />
    </section>
  );
}

/** The line between the middle and the side panel: drag it to change the panel's width (kept between launches). */
function Divider({ row }: { row: RefObject<HTMLDivElement | null> }) {
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const box = row.current;
    if (!box) return;
    e.preventDefault();
    const right = box.getBoundingClientRect().right;
    const most = Math.max(SIDE_MIN, box.clientWidth - MIDDLE_MIN);
    const move = (m: globalThis.PointerEvent) => useLayout.getState().setSideWidth(Math.min(most, Math.max(SIDE_MIN, right - m.clientX)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Drag to resize the side panel" onPointerDown={drag}
      className="relative w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-left-1 before:w-2 hover:bg-accent" />
  );
}

/** Where a dragged tab lands in an area: "split" opens it to the side, "here" shows it in the area itself. */
type Landing = "split" | "here" | null;

/** How far right in the middle a tab must be dragged to open it to the side (as a share of the middle's width). */
const SPLIT_FROM = 0.6;

/** While a tab is dragged, the area it would take is shaded as you move over it: the right of the middle opens it to
 *  the side (shaded as wide as the panel will be), the side panel takes it in place of its tab, and the side panel's
 *  own tab comes back anywhere in the middle. Nothing is drawn where it can't land. */
function DropTarget({ area }: { area: "middle" | "side" }) {
  const dragging = useTabDrag((s) => s.dragging);
  const sideId = useTabs((s) => s.sideId);
  const sideWidth = useLayout((s) => s.sideWidth);
  const [landing, setLanding] = useState<{ at: Landing; width: number }>({ at: null, width: 0 });
  if (!dragging || dragging === OVERVIEW_ID || (area === "side" && dragging === sideId)) return null;

  const pick = (e: DragEvent<HTMLDivElement>): Landing => {
    if (area === "side" || dragging === sideId) return "here";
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
    if (landing.at && dragging === sideId && area === "middle") { tabs.closeSide(); tabs.select(moved); }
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
