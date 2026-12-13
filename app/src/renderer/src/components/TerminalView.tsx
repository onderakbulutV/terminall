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

  return <div ref={box} className="terminal-box absolute inset-0 px-4 py-3" />;
}
