import { AGENTS, isChatAgent, type AgentId } from "@shared/agents";
import { folderName, workspaceOf, type Workspace } from "@shared/workspaces";
import type { Place } from "../panes/shownPlace";
import { createAgentIn } from "../sidebar/workspaceActions";
import { openIn } from "../sidebar/worktreeActions";
import { startChat } from "../store/chats";
import type { PaletteItem } from "./item";

/** A start: what it is called, how it looks and what it does in a place. */
interface Start { id: string; icon: PaletteItem["icon"]; label: string; run(place: Place, name: string): void }

/** A chat and a terminal for each installed agent, and an agent of terminALL's own. */
const starts = (installed: readonly AgentId[]): Start[] => [
  ...installed.filter(isChatAgent).map((agent): Start => ({ id: `chat-${agent}`, icon: agent, label: `New ${AGENTS[agent].short} chat`,
    run: (p) => void startChat(agent, p.cwd, p.workspace) })),
  { id: "agent", icon: "agent", label: "New agent", run: (p) => createAgentIn(p.workspace ? p.cwd : undefined) },
  ...installed.map((agent): Start => ({ id: `terminal-${agent}`, icon: agent, label: `${AGENTS[agent].name} in a terminal`,
    run: (p, name) => openIn(p.workspace, p.cwd, agent, name) })),
];

/** What can be started here, then in each other workspace; only those here are listed before anything is typed. */
export function startItems(here: Place, workspaces: Workspace[], home: string, installed: readonly AgentId[]): PaletteItem[] {
  const own = here.workspace ?? workspaceOf(here.cwd, workspaces)?.id;
  const places: Place[] = [here, ...workspaces.filter((w) => w.id !== own).map((w) => ({ cwd: w.folders[0], workspace: w.id }))];
  return places.flatMap((place, at) => {
    const name = workspaces.find((w) => w.id === place.workspace)?.name ?? folderName(place.cwd);
    return starts(installed).map((start): PaletteItem => ({
      id: `${start.id}:${place.cwd}`, group: "Actions", icon: start.icon, label: start.label,
      sub: place.cwd === home ? "in your home folder" : `in ${name}`,
      section: at === 0 ? "Start" : undefined, run: () => start.run(place, name),
    }));
  });
}
