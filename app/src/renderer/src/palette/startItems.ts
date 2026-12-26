import type { ChatAgent } from "@shared/chat";
import { folderName, workspaceOf, type Workspace } from "@shared/workspaces";
import type { Place } from "../panes/shownPlace";
import { createAgentIn } from "../sidebar/workspaceActions";
import { openIn } from "../sidebar/worktreeActions";
import { startChat } from "../store/chats";
import type { PaletteItem } from "./item";

/** The parts of a start that differ: what it is called, how it looks and what it does in a place. */
const STARTS: { id: string; icon: PaletteItem["icon"]; label: string; run(place: Place, name: string): void }[] = [
  ...(["claude", "codex"] as ChatAgent[]).map((agent) => ({
    id: `chat-${agent}`, icon: agent, label: `New ${agent === "claude" ? "Claude" : "Codex"} chat`,
    run: (p: Place) => void startChat(agent, p.cwd, p.workspace),
  })),
  { id: "agent", icon: "agent", label: "New agent", run: (p) => createAgentIn(p.workspace ? p.cwd : undefined) },
  { id: "terminal-claude", icon: "claude", label: "Claude Code in a terminal", run: (p, name) => openIn(p.workspace, p.cwd, "claude", name) },
  { id: "terminal-codex", icon: "codex", label: "Codex in a terminal", run: (p, name) => openIn(p.workspace, p.cwd, "codex", name) },
];

/** What can be started here, then in each other workspace; only those here are listed before anything is typed. */
export function startItems(here: Place, workspaces: Workspace[], home: string): PaletteItem[] {
  const own = here.workspace ?? workspaceOf(here.cwd, workspaces)?.id;
  const places: Place[] = [here, ...workspaces.filter((w) => w.id !== own).map((w) => ({ cwd: w.folders[0], workspace: w.id }))];
  return places.flatMap((place, at) => {
    const name = workspaces.find((w) => w.id === place.workspace)?.name ?? folderName(place.cwd);
    return STARTS.map((start): PaletteItem => ({
      id: `${start.id}:${place.cwd}`, group: "Actions", icon: start.icon, label: start.label,
      sub: place.cwd === home ? "in your home folder" : `in ${name}`,
      section: at === 0 ? "Start" : undefined, run: () => start.run(place, name),
    }));
  });
}
