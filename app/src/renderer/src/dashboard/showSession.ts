import type { SessionRow } from "@shared/dashboard";
import type { NoticeTarget } from "@shared/notifications";
import { useDashboard } from "../store/dashboard";
import { useComposer } from "../store/composer";
import { useTabs } from "../store/tabs";
import { notify } from "../store/toasts";

/** Shows a session: its terminal tab when it runs in the app, else a tab to read it (and it becomes the selected
 *  session, for the views that act on that). */
export function showSession(row: SessionRow): void {
  const tabs = useTabs.getState();
  if (row.terminal && tabs.tabs.some((t) => t.id === row.terminal)) {
    tabs.select(row.terminal);
    useDashboard.getState().select(row.sid);
    return;
  }
  tabs.openSession(row.sid, row.name);
  useDashboard.getState().select(row.sid);
}

/** A clicked notification's session, found by its id, else by its terminal. */
export function showNoticeTarget(target: NoticeTarget): void {
  const rows = useDashboard.getState().state?.sessions ?? [];
  const row = rows.find((r) => r.sid === target.sid) ?? rows.find((r) => r.live && target.tty && r.tty === target.tty);
  if (row) showSession(row);
  else if (target.sid) select(target.sid);
}

function select(sid: string): void {
  useTabs.getState().showOverview();
  const dashboard = useDashboard.getState();
  const row = dashboard.state?.sessions.find((r) => r.sid === sid);
  if (dashboard.attention && row && !row.attention && useComposer.getState().typedFor !== sid) {
    dashboard.showAttention(false);                       // the filter would hide it
    notify("Needs attention filter turned off to show " + row.name, "information", 3);
  }
  dashboard.select(sid);
}
