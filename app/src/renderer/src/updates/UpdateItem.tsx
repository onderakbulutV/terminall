import { goOnWithUpdate, useUpdate } from "./updates";
import { barText } from "./updateWords";

/** The status bar's word of a newer terminALL: a click goes on with it. */
export function UpdateItem() {
  const state = useUpdate((s) => s.state);
  const text = barText(state);
  if (!text) return null;
  if (state?.phase === "downloading") return <span className="whitespace-nowrap">{text}</span>;
  return (
    <button type="button" onClick={() => void goOnWithUpdate()}
      className="cursor-pointer rounded px-1.5 font-medium whitespace-nowrap text-accent hover:bg-row-hover">{text}</button>
  );
}
