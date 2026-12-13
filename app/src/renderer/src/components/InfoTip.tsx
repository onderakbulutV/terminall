import { useId } from "react";
import { InfoIcon } from "./icons";

/** An ⓘ beside a name that shows a short explanation while it is hovered or focused, instead of a line of help
 *  under it. Keep `text` to a sentence or two. */
export function InfoTip({ text, label = "About this" }: { text: string; label?: string }) {
  const id = useId();
  return (
    <span className="group/tip relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-describedby={id}
        className="grid size-5 cursor-pointer place-items-center rounded-full text-faint hover:text-bright focus-visible:text-bright">
        <InfoIcon className="size-4" />
      </button>
      <span role="tooltip" id={id}
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-max max-w-72 -translate-x-1/2 rounded-lg border border-border-focus bg-panel px-3 py-2 text-body font-normal text-text opacity-0 shadow-xl transition-opacity group-focus-within/tip:visible group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:opacity-100">
        {text}
      </span>
    </span>
  );
}
