// What a session's context menu in the sidebar does.
import type { SessionRow } from "@shared/dashboard";
import { workspaceOf, type Workspace } from "@shared/workspaces";
import { askToConfirm } from "../dialogs/confirm";
import { sessionTabId, useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { continueWording, resumeIdOf } from "./continueHere";
import { closeWording } from "./closeWording";
import { notify } from "../store/toasts";

/** Asks, then opens a tab here that continues the session, under the workspace whose folder holds it. */
export async function continueInApp(row: SessionRow, workspaces: Workspace[]): Promise<void> {
  const resume = resumeIdOf(row);
  if (!resume) return;
  const { title, body } = continueWording(row);
  if (!(await askToConfirm({ title, body, confirm: "Continue here" }))) return;
  useTabs.getState().remove(sessionTabId(row.sid));        // its read-only tab, if open
  terminals.open({ launch: { cwd: row.cwd || undefined, agent: row.agent, resume }, name: row.name, workspace: workspaceOf(row.cwd, workspaces)?.id });
}

/** Asks, then closes an open session: its agent stops, its conversation is kept. */
export async function closeSessionHere(row: SessionRow): Promise<void> {
  if (!(await askToConfirm(closeWording(row)))) return;
  const reply = await window.terminall.queries.query("closeSession", { sid: row.sid });
  const error = !reply.ok ? reply.error : reply.result.closed ? "" : reply.result.error;
  if (error) notify(error, "warning", 5);
}
