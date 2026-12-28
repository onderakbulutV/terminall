// Each agent's session reader. Claude Code and Codex have readers of their own beside this list (the dashboard shows
// more of them: their plans' windows, their prompts). An agent without an entry here still shows each window it runs in.
import { AGENT_IDS, type AgentId } from "@shared/agents";
import { GrokSessions } from "./grok/sessions";
import { GrokFiles } from "./grok/store";
import { WindowSessions, type ProgramOf, type SessionReader } from "./sessionReader";
import type { CoreSettings } from "./settings";
import type { Sources } from "./sources";

type Make = (sources: Sources, settings: CoreSettings, program: ProgramOf, trim?: boolean) => SessionReader;

const BESIDE: readonly AgentId[] = ["claude", "codex"];
const READERS: Partial<Record<AgentId, Make>> = {
  grok: (sources, settings, program, trim) => new GrokSessions({ store: new GrokFiles(sources.grokHome), processes: sources.ttyProcesses,
    workingDirs: sources.workingDirs, program, home: sources.home, settings, trim }),
};

export function otherReaders(sources: Sources, settings: CoreSettings, program: ProgramOf, trim?: boolean): SessionReader[] {
  return AGENT_IDS.filter((a) => !BESIDE.includes(a)).map((a) => READERS[a]?.(sources, settings, program, trim)
    ?? new WindowSessions(a, sources.ttyProcesses, sources.workingDirs, settings, program));
}
