import { useEffect, useMemo, type ReactNode } from "react";
import type { SheetProps } from "../registry";
import { AgentContext } from "./AgentContext";
import { AgentOff } from "./AgentOff";
import { AgentsView } from "./agents/AgentsView";
import { RequestsView } from "./requests/RequestsView";
import { useDraftSettlement } from "./requests/useDraftSettlement";
import { useRequests } from "./requestsStore";
import { useAgentView } from "./useAgentView";
import { setSheetOpen } from "./voiceFields";

/** What General Agent Chat and Agents share: the core's view (asked every second) and the switch to turn it on. The
 *  core decides; these draw and ask. */
function AgentShell({ children }: { children: ReactNode }) {
  const { view, error, reload } = useAgentView();
  useEffect(() => {
    useRequests.getState().opening();
    setSheetOpen(true);
    return () => setSheetOpen(false);
  }, []);
  useDraftSettlement(view);
  const context = useMemo(() => (view && view.enabled ? { view, reload } : null), [view, reload]);

  if (!view) return <p className="p-6 text-body text-muted">{error || "Loading…"}</p>;
  if (!view.enabled || !context) return <AgentOff />;
  return (
    <AgentContext.Provider value={context}>
      <div className="flex h-full min-h-0 flex-col">{children}</div>
    </AgentContext.Provider>
  );
}

/** General Agent Chat (g): one request becomes a task card per project, drafted, reviewed and approved here. */
export function AgentSheet(_: SheetProps) {
  return <AgentShell><RequestsView /></AgentShell>;
}

/** Agents: each works on a goal one step at a time; the sidebar lists them, the one chosen shows here. */
export function AgentsSheet(_: SheetProps) {
  return <AgentShell><AgentsView /></AgentShell>;
}
