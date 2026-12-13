import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentView } from "@shared/agent";

/** The agent sheet's view, asked again every `everyMs` and on `reload()` (after each action). A new view replaces
 *  the old only when something in it changed, so fields being edited aren't drawn again for nothing. An answer that
 *  comes after a later question's is dropped. */
export function useAgentView(everyMs = 1000): { view: AgentView | null; error: string; reload(): Promise<void> } {
  const [view, setView] = useState<AgentView | null>(null);
  const [error, setError] = useState("");
  const asked = useRef(0);
  const look = useRef("");
  const live = useRef(true);

  const reload = useCallback(async () => {
    const ask = ++asked.current;
    const reply = await window.terminall.queries.query("agentView", {});
    if (!live.current || ask !== asked.current) return;
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setError("");
    const next = JSON.stringify(reply.result);
    if (next === look.current) return;
    look.current = next;
    setView(reply.result);
  }, []);

  useEffect(() => {
    live.current = true;
    void reload();
    const timer = setInterval(() => void reload(), everyMs);
    return () => {
      live.current = false;
      clearInterval(timer);
    };
  }, [reload, everyMs]);

  return { view, error, reload };
}
