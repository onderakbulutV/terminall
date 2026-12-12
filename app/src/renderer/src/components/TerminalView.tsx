import { useEffect, useRef } from "react";
import { terminals } from "../terminal/sessions";

/** One terminal's box. Every tab keeps its box (and scrollback); only the active one is shown. */
export function TerminalView({ id, active }: { id: string; active: boolean }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const session = terminals.get(id);
    const node = box.current;
    if (!session || !node) return;
    session.mount(node);
    const observer = new ResizeObserver(() => session.fit());
    observer.observe(node);
    return () => observer.disconnect();
  }, [id]);

  useEffect(() => {
    if (!active) return;
    const session = terminals.get(id);
    session?.fit();
    session?.focus();
  }, [id, active]);

  return <div ref={box} hidden={!active} className="absolute inset-0 px-3 py-2" />;
}
