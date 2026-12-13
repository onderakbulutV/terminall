import { useEffect, useMemo } from "react";
import type { SheetProps } from "../registry";
import { AgentContext } from "./AgentContext";
import { AgentOff } from "./AgentOff";
import { AgentsView } from "./agents/AgentsView";
import { RequestsView } from "./requests/RequestsView";
import { useDraftSettlement } from "./requests/useDraftSettlement";
import { useRequests } from "./requestsStore";
import { useAgentView } from "./useAgentView";
import { ViewTabs } from "./ViewTabs";
import { setSheetOpen } from "./voiceFields";

/** General Agent Chat (g): one request becomes a task card per project, drafted, reviewed and approved here (the
 *  Requests tab), and agents work on a goal one step at a time (the Agents tab). The core decides; this draws and asks. */
export function AgentSheet(_: SheetProps) {
  const { view, error, reload } = useAgentView();
  const tab = useRequests((s) => s.tab);
  useEffect(() => {
    useRequests.getState().opening();
    setSheetOpen(true);
    return () => setSheetOpen(false);
  }, []);
  useDraftSettlement(view);
  const context = useMemo(() => (view && view.enabled ? { view, reload } : null), [view, reload]);

  if (!view) return <p className="p-4 text-xs text-muted">{error || "Loading…"}</p>;
  if (!view.enabled || !context) return <AgentOff />;
  return (
    <AgentContext.Provider value={context}>
      <div className="flex h-full min-h-0 flex-col">
        <p className="border-b border-border px-4 py-1.5 text-[11px] text-faint">
          {`${view.providerLabel}${view.model ? " · " + view.model : ""}${view.demo ? " · demo" : ""} · ⌘Enter: `
            + `${tab === "agents" ? "start or send" : "draft"} · Esc: close`}
        </p>
        <ViewTabs />
        {tab === "requests" ? <RequestsView /> : <AgentsView />}
      </div>
    </AgentContext.Provider>
  );
}
