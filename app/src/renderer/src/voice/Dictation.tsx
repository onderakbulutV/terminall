import { useEffect, useLayoutEffect, useRef } from "react";
import { DictationBar } from "./DictationBar";
import { DictationProblem } from "./DictationProblem";
import { dictationView } from "./dictationView";
import { useLanguageName } from "./language";
import { barPlacement, problemPlacement, type Box } from "./layout";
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

/** Dictation over the window: the bar inside the field being dictated into, a problem just above it. Not a
 *  dialog: only its buttons take clicks, and the cursor stays in the field. */
export function Dictation() {
  const snapshot = useVoice((s) => s.snapshot);
  const view = dictationView(snapshot);
  const language = useLanguageName(snapshot.locale || undefined);
  const bar = useRef<HTMLDivElement>(null);
  const problem = useRef<HTMLElement>(null);

  const place = () => {
    const field = fieldBox();
    const window_ = { width: window.innerWidth, height: window.innerHeight,
      top: document.querySelector("[data-window-bar]")?.getBoundingClientRect().bottom ?? 0 };
    if (bar.current) {
      const at = barPlacement(field, window_, { width: bar.current.offsetWidth, height: bar.current.offsetHeight });
      moveTo(bar.current, at);
      const room = at.where === "inside" ? at.room : 0;
      if (room !== useVoice.getState().room) useVoice.setState({ room });
    }
    if (problem.current) {
      moveTo(problem.current, problemPlacement(field, window_, { width: problem.current.offsetWidth, height: problem.current.offsetHeight }));
    }
  };
  useLayoutEffect(place);                              // after every redraw: the words change the bar's width
  useEffect(() => {
    const onResize = () => place();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div className="dictation" data-state={view.state}>
      {view.bar && <DictationBar ref={bar} view={view} language={language} />}
      {view.problem && <DictationProblem ref={problem} view={view} />}
    </div>
  );
}
