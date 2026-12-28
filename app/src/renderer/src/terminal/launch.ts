import type { StartKind } from "@shared/agents";
import type { Launch } from "@shared/terminal";

/** What a new terminal can run: a plain shell, Claude Code or Codex. */
export type SessionKind = StartKind;

/** A terminal in `folder` that starts the kind's agent there (a plain shell for "terminal"). */
export const launchIn = (folder: string, kind: SessionKind): Launch =>
  ({ cwd: folder, agent: kind === "terminal" ? undefined : kind });
