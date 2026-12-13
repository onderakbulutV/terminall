import { useId } from "react";
import { InfoIcon } from "./icons";

/** An ⓘ beside a name that shows a short explanation while it is hovered or focused, instead of a line of help
 *  under it. Keep `text` to a sentence or two. `control`: as big as the buttons beside it (a field's tool line). */
export function InfoTip({ text, label = "About this", control = false }: { text: string; label?: string; control?: boolean }) {
  const id = useId();
  return (
    <span className="group/tip relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-describedby={id}
        className={`grid cursor-pointer place-items-center text-faint hover:text-bright focus-visible:text-bright ${
          control ? "size-8 rounded-lg hover:bg-row-hover" : "size-5 rounded-full"}`}>
        <InfoIcon className="size-4" />
      </button>
      <span role="tooltip" id={id}
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-max max-w-72 -translate-x-1/2 rounded-lg border border-border-focus bg-panel px-3 py-2 text-body font-normal text-text opacity-0 shadow-xl transition-opacity group-focus-within/tip:visible group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:opacity-100">
        {text}
      </span>
    </span>
  );
}
