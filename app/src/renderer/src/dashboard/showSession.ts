import type { SessionRow } from "@shared/dashboard";
import type { NoticeTarget } from "@shared/notifications";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";

/** Shows a session: its tab when it runs in the app, else the dashboard with it selected. */
export function showSession(row: SessionRow): void {
  const tabs = useTabs.getState();
  if (row.terminal && tabs.tabs.some((t) => t.id === row.terminal)) {
    tabs.select(row.terminal);
    return;
  }
  select(row.sid);
}

/** A clicked notification's session, found by its id, else by its terminal. */
export function showNoticeTarget(target: NoticeTarget): void {
  const rows = useDashboard.getState().state?.sessions ?? [];
  const row = rows.find((r) => r.sid === target.sid) ?? rows.find((r) => r.live && target.tty && r.tty === target.tty);
  if (row) showSession(row);
  else if (target.sid) select(target.sid);
}

function select(sid: string): void {
  useTabs.getState().showDashboard();
  if (useDashboard.getState().options.feedFor !== sid) useDashboard.getState().focus(sid);
}
