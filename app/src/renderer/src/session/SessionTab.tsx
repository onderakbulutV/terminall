import { useEffect } from "react";
import { DetailsPanel } from "../dashboard/DetailsPanel";
import { RepliesSheet } from "../sheets/RepliesSheet";
import { useDashboard } from "../store/dashboard";
import type { Tab } from "../store/tabs";

/** A session that runs outside the app's terminals (or has closed): what it is doing and its last messages, to
 *  read. Only a session started in one of terminALL's own tabs can be used from here. */
export function SessionTab({ tab }: { tab: Tab }) {
  const sid = tab.sid ?? "";
  const state = useDashboard((s) => s.state);
  const select = useDashboard((s) => s.select);
  const row = state?.sessions.find((r) => r.sid === sid);

  // the details come for the selected session
  useEffect(() => {
    if (useDashboard.getState().options.feedFor !== sid) select(sid);
  }, [sid, select]);

  const where = !row ? "This session isn't listed any more."
    : !row.live ? "This session has closed. Its history is below, to read."
    : "This session runs outside terminALL (in another terminal or an editor), so it can only be read here. "
      + "Sessions you start from a workspace in the sidebar open as tabs you can use.";

  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden bg-bg">
      <p className="shrink-0 border-b border-border bg-bar px-4 py-2 text-xs text-muted">{where}</p>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,38%)_1fr]">
        <div className="flex min-h-0 flex-col border-r border-border">
          <DetailsPanel details={state?.details?.sid === sid ? state.details : null} now={state?.now ?? 0} home={state?.home ?? ""} />
        </div>
        <div className="min-h-0 overflow-auto">
          <RepliesSheet args={{ sid }} close={() => {}} />
        </div>
      </div>
    </div>
  );
}
