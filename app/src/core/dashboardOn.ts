// The dashboard over one source's sessions (this Mac's or the demo's): Claude Code's, Codex's when shown, and every other
// agent's.
import { ClaudeSessions, claudeFolders } from "./claude/sessions";
import type { PriceTable } from "./claude/pricing";
import { CodexSessions } from "./codex/sessions";
import { Dashboard } from "./dashboard";
import { readTail } from "./files";
import { otherReaders } from "./readers";
import { parseQuestion } from "./questions/parse";
import type { ScreenOf } from "./questions/watch";
import type { ProgramOf } from "./sessionReader";
import type { CoreSettings } from "./settings";
import type { Sources } from "./sources";

/** `screen`: what a session's terminal shows now (Codex's rows read their prompts from it). `trim`: false keeps every
 *  event of the transcripts, for a report of a whole day. `program`: what the program in a terminal says of itself. */
export function dashboardOn(sources: Sources, settings: CoreSettings, screen: ScreenOf, prices?: PriceTable,
  trim?: boolean, program: ProgramOf = () => null): Dashboard {
  const { home } = sources;
  const claude = new ClaudeSessions(claudeFolders(sources.claudeDir),
    { read: readTail, processes: sources.processes, home, settings, prices, trim });
  const codex = settings.codex ? new CodexSessions(sources.codexHome, {
    read: readTail, processes: sources.ttyProcesses, workingDirs: sources.workingDirs, home, settings,
    readOtherPrompt: parseQuestion, screen, trim,
  }) : null;
  return new Dashboard(claude, settings, codex, otherReaders(sources, settings, program, trim));
}
