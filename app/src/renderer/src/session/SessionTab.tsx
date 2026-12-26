import { useEffect } from "react";
import { DetailsPanel } from "../dashboard/DetailsPanel";
import { RepliesSheet } from "../sheets/RepliesSheet";
import { useDashboard } from "../store/dashboard";
import type { Tab } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { TerminalIcon } from "../components/icons";
import { buttonClass } from "../components/Button";
import { resumeIdOf } from "../sidebar/continueHere";
import { continueInApp } from "../sidebar/sessionActions";

/** A session that runs outside the app's terminals (or has closed): what it is doing and its last messages, to
 *  read, and a button to continue it in a terminal tab here. */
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
    : !row.live ? "This session has closed. Its history is below; continue it here to pick it up again."
    : "This session runs outside terminALL, in another terminal or an editor, so it can only be read here.";
  const canContinue = Boolean(row && resumeIdOf(row));

  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden bg-bg">
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-bar px-4 py-2">
        <p className="min-w-0 flex-1 text-body text-muted">{where}</p>
        {canContinue && row && (
          <button type="button" onClick={() => void continueInApp(row, useWorkspaces.getState().workspaces)}
            className={buttonClass("primary")}>
            <TerminalIcon className="size-4" />Continue in terminALL
          </button>
        )}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,38%)_1fr]">
        <div className="flex min-h-0 flex-col border-r border-border">
          <DetailsPanel cost tokens details={state?.details?.sid === sid ? state.details : null} now={state?.now ?? 0} home={state?.home ?? ""} />
        </div>
        <div className="min-h-0 overflow-auto">
          <RepliesSheet args={{ sid }} close={() => {}} />
        </div>
      </div>
    </div>
  );
}
