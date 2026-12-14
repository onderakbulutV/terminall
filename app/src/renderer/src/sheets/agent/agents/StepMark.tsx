import { CheckIcon, CloseIcon, SpinnerIcon } from "../../../components/icons";
import type { StepState } from "../agentTalk";

const WORDS: Record<StepState, string> = { done: "Done", partial: "Done in part", failed: "Not done", running: "Under way", stopped: "Stopped" };

/** Where a step or a phase stands, as one small circle: green with a tick when done, turning while under way, amber
 *  when done in part, red when not done, an empty ring when it stopped or hasn't started. */
export function StepMark({ state, waiting = false }: { state: StepState | "next"; waiting?: boolean }) {
  const label = state === "next" ? "Not started" : waiting && state === "running" ? "Waiting for you" : WORDS[state];
  const ring = "grid size-4 shrink-0 place-items-center rounded-full";
  return (
    <span role="img" aria-label={label} title={label} className="inline-grid size-4 shrink-0 place-items-center">
      {state === "done" && <span className={`${ring} bg-ok text-bg`}><CheckIcon className="size-3" /></span>}
      {state === "partial" && <span className={`${ring} bg-warn text-bg`}><CheckIcon className="size-3" /></span>}
      {state === "failed" && <span className={`${ring} bg-err text-bg`}><CloseIcon className="size-2.5" /></span>}
      {state === "running" && (waiting
        ? <span className={`${ring} border-2 border-warn`} />
        : <SpinnerIcon className="size-4 text-accent" />)}
      {(state === "stopped" || state === "next") && <span className={`${ring} border-[1.5px] border-border-focus`} />}
    </span>
  );
}
