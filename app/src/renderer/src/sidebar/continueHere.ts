// Moving a session that runs outside the app (in Terminal.app or an editor) into a terminal tab here, where the agent
// continues it with its history: the id it continues by and the wording. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import { RESUME_ID } from "@shared/terminal";

/** The id the agent continues the session by (Claude Code's session id, Codex's thread id, a running Codex session's
 *  too once its thread is known); null when it isn't known or isn't safe to type. */
export function resumeIdOf(row: Pick<SessionRow, "resume">): string | null {
  const id = row.resume ?? "";
  return /^\d+$/.test(id) || !RESUME_ID.test(id) ? null : id;
}

/** What the confirmation says before a session moves here (a closed one just opens again with its history). */
export function continueWording(row: SessionRow): { title: string; body: string } {
  if (!row.live) return { title: `Continue ${row.name} in terminALL?`, body: "It opens in a new tab here and picks up with its history." };
  const where = row.status === "working" ? " It is working right now: let it finish, or stop it there first." : "";
  return {
    title: `Continue ${row.name} in terminALL?`,
    body: `It opens in a new tab here and picks up with its history. Quit it in the other terminal first: the same session open in two places mixes up its history.${where}`,
  };
}
