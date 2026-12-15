import { useEffect, useRef } from "react";
import { terminals } from "../terminal/sessions";

/** One terminal's box (its pane hides it while another tab is shown; it keeps its scrollback). */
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

  // Padding stays on the outer box: the fit addon counts its box's padding as room and would cut off line ends.
  return (
    <div className="absolute inset-0 px-4 py-3">
      <div ref={box} className="terminal-box size-full" />
    </div>
  );
}
