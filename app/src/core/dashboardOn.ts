// The dashboard over one source's sessions (this Mac's or the demo's): Claude Code's, and Codex's when shown.
import { ClaudeSessions, claudeFolders } from "./claude/sessions";
import type { PriceTable } from "./claude/pricing";
import { CodexSessions } from "./codex/sessions";
import { Dashboard } from "./dashboard";
import { readTail } from "./files";
import { parseQuestion } from "./questions/parse";
import type { ScreenOf } from "./questions/watch";
import type { CoreSettings } from "./settings";
import type { Sources } from "./sources";

/** `screen`: what a session's terminal shows now (Codex's rows read their prompts from it). */
export function dashboardOn(sources: Sources, settings: CoreSettings, screen: ScreenOf, prices?: PriceTable): Dashboard {
  const { home } = sources;
  const claude = new ClaudeSessions(claudeFolders(sources.claudeDir),
    { read: readTail, processes: sources.processes, home, settings, prices });
  const codex = settings.codex ? new CodexSessions(sources.codexHome, {
    read: readTail, processes: sources.ttyProcesses, workingDirs: sources.workingDirs, home, settings,
    readOtherPrompt: parseQuestion, screen,
  }) : null;
  return new Dashboard(claude, settings, codex);
}
