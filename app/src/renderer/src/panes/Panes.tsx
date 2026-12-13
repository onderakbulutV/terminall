import { useRef, useState, type DragEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { SideIcon, ToMiddleIcon } from "../components/icons";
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
        <DropZone />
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

/** While a tab is dragged, where it can land in the middle: the right part opens it to the side, and the side
 *  panel's own tab comes back to the middle anywhere in it. */
function DropZone() {
  const dragging = useTabDrag((s) => s.dragging);
  const sideId = useTabs((s) => s.sideId);
  const [hot, setHot] = useState(false);              // :hover doesn't follow a drag
  if (!dragging || dragging === OVERVIEW_ID) return null;
  const back = dragging === sideId;
  const over = (e: DragEvent) => { if (e.dataTransfer.types.includes(TAB_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const tabs = useTabs.getState();
    const moved = e.dataTransfer.getData(TAB_DRAG_TYPE) || dragging;
    if (back) { tabs.closeSide(); tabs.select(moved); } else tabs.openToSide(moved);
    setHot(false);
    useTabDrag.getState().set(null);
  };
  return (
    <div onDragOver={over} onDrop={drop} onDragEnter={() => setHot(true)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHot(false); }}
      className={`absolute inset-y-0 right-0 z-30 p-3 ${back ? "left-0" : "w-2/5"}`}>
      <div className={`flex h-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-body transition-colors ${
        hot ? "border-accent bg-panel/95 text-bright" : "border-accent/40 bg-bg/90 text-muted"}`}>
        {back ? <ToMiddleIcon className="size-6" /> : <SideIcon className="size-6" />}
        {back ? "Show in the middle" : "Open to the side"}
      </div>
    </div>
  );
}
