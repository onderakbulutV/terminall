import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { clamp, keyedWidth, type Bounds } from "../panes/widths";

interface Props {
  label: string;
  /** The pane's width as it is drawn. */
  width: number;
  /** How far it can be dragged now. */
  bounds: Pick<Bounds, "min" | "max">;
  /** The width a double-click goes back to. */
  initial: number;
  /** The arrow (and the drag direction) that makes the pane wider: right for a pane on the left of the line. */
  grows: "ArrowLeft" | "ArrowRight";
  onWidth(width: number): void;
}

/** The line between two panes: drag it to change the pane's width, double-click it for the initial width, or focus it
 *  and use the arrow keys (Shift for bigger steps, Home and End for the smallest and the largest). */
export function ResizeHandle({ label, width, bounds, initial, grows, onWidth }: Props) {
  const [dragging, setDragging] = useState(false);

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const sign = grows === "ArrowRight" ? 1 : -1;
    const move = (m: globalThis.PointerEvent) => onWidth(clamp(width + sign * (m.clientX - startX), bounds));
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setDragging(false);
    };
    // the cursor stays a resize cursor and nothing gets selected while the line moves over text
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setDragging(true);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = keyedWidth(e.key, e.shiftKey, width, bounds, grows);
    if (next === null) return;
    e.preventDefault();
    onWidth(next);
  };

  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuenow={width} aria-valuemin={bounds.min} aria-valuemax={Number.isFinite(bounds.max) ? bounds.max : undefined}
      onPointerDown={drag} onKeyDown={key} onDoubleClick={() => onWidth(clamp(initial, bounds))}
      className={`relative z-20 w-px shrink-0 cursor-col-resize outline-none transition-colors duration-150 before:absolute before:inset-y-0 before:-left-1 before:w-[9px] hover:bg-accent focus-visible:bg-accent ${
        dragging ? "bg-accent" : "bg-border"}`} />
  );
}
