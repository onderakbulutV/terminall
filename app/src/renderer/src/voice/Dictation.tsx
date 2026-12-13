import { useEffect, useLayoutEffect, useRef } from "react";
import { DictationProblem } from "./DictationProblem";
import { dictationView } from "./dictationView";
import { problemPlacement, type Box } from "./layout";
import { inSight } from "./inSight";
import { useVoice } from "./store";

/** The box of the field being dictated into, while it can be seen. */
function fieldBox(): Box | null {
  const box = useVoice.getState().last?.node.element();
  if (!inSight(box)) return null;
  const r = box.getBoundingClientRect();
  return r.width && r.height ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
}

const moveTo = (node: HTMLElement, at: { left: number; top: number }) => {
  node.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
};

/** Dictation over the window: only a problem, just above the field being dictated into. While it listens, the
 *  field's microphone (filled with the accent) and the field's ring say so; nothing else opens. */
export function Dictation() {
  const snapshot = useVoice((s) => s.snapshot);
  const view = dictationView(snapshot);
  const problem = useRef<HTMLElement>(null);

  const place = () => {
    const field = fieldBox();
    const window_ = { width: window.innerWidth, height: window.innerHeight,
      top: document.querySelector("[data-window-bar]")?.getBoundingClientRect().bottom ?? 0 };
    if (problem.current) {
      moveTo(problem.current, problemPlacement(field, window_, { width: problem.current.offsetWidth, height: problem.current.offsetHeight }));
    }
  };
  useLayoutEffect(place);                              // after every redraw: the problem's text sets its width
  useEffect(() => {
    const onResize = () => place();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div className="dictation" data-state={view.state}>
      {view.problem && <DictationProblem ref={problem} view={view} />}
    </div>
  );
}
