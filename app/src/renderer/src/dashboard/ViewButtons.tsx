import { openChanges, openTimeline } from "../sheets/openViews";

const BUTTON = "cursor-pointer rounded px-1.5 font-normal text-muted hover:bg-row-hover hover:text-bright";

/** The selected row's timeline and git changes, from the Details panel's header. */
export function ViewButtons() {
  return (
    <span className="flex gap-1">
      <button type="button" className={BUTTON} title="Timeline of the selected row (l)" onClick={() => openTimeline()}>Timeline</button>
      <button type="button" className={BUTTON} title="Git changes (d)" onClick={() => openChanges()}>Git changes</button>
    </span>
  );
}
