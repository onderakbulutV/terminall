// Moving a session that runs outside the app (in Terminal.app or an editor) into a terminal tab here, where the agent
// continues it with its history: the id it continues by and the wording. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import { RESUME_ID } from "@shared/terminal";

/** The id the agent continues the session by; null when it can't be continued (a Codex session known only by its
 *  process, or an id that isn't safe to type). */
export function resumeIdOf(row: SessionRow): string | null {
  const id = row.agent === "codex" ? (row.sid.startsWith("codex:") ? row.sid.slice(6) : "") : row.sid;
  return /^\d+$/.test(id) || !RESUME_ID.test(id) ? null : id;
}

/** What the confirmation says before a session moves here. */
export function continueWording(row: SessionRow): { title: string; body: string } {
  const where = row.status === "working" ? " It is working right now: let it finish, or stop it there first." : "";
  return {
    title: `Continue ${row.name} in terminALL?`,
    body: `It opens in a new tab here and picks up with its history. Quit it in the other terminal first: the same session open in two places mixes up its history.${where}`,
  };
}
