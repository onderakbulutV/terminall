import { openChanges, openTimeline } from "../sheets/openViews";
import { HEAD_BUTTON } from "./PanelHead";


/** The selected row's timeline and git changes, from the Details panel's header. */
export function ViewButtons() {
  return (
    <span className="flex gap-1">
      <button type="button" className={HEAD_BUTTON} title="Timeline of the selected row (l)" onClick={() => openTimeline()}>Timeline</button>
      <button type="button" className={HEAD_BUTTON} title="Git changes (d)" onClick={() => openChanges()}>Git changes</button>
    </span>
  );
}
