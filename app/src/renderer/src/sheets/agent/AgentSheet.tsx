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

/** What General Agent Chat and Agents share: the core's view (asked every second), the switch to turn it on, and a
 *  line naming who drafts and what ⌘Enter does. The core decides; these draw and ask. */
function AgentShell({ enter, children }: { enter: string; children: ReactNode }) {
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
      <div className="flex h-full min-h-0 flex-col">
        <p className="border-b border-border px-4 py-2 text-body text-faint">
          {`${view.providerLabel}${view.model ? " · " + view.model : ""}${view.demo ? " · demo" : ""} · ⌘Enter: ${enter}`}
        </p>
        {children}
      </div>
    </AgentContext.Provider>
  );
}

/** General Agent Chat (g): one request becomes a task card per project, drafted, reviewed and approved here. */
export function AgentSheet(_: SheetProps) {
  return <AgentShell enter="draft"><RequestsView /></AgentShell>;
}

/** Agents: each works on a goal one step at a time; the sidebar lists them, the one chosen shows here. */
export function AgentsSheet(_: SheetProps) {
  return <AgentShell enter="start or send"><AgentsView /></AgentShell>;
}
