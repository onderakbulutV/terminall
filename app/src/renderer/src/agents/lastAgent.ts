// Which agent a new chat or terminal starts with: the one last used for it in that workspace, else the one last used
// anywhere, else the first installed. DOM-free but for the storage it is given, so it is tested in node.
import { AGENT_IDS, AGENTS, isAgentId, type AgentId } from "@shared/agents";

export type Starts = "chat" | "terminal";
type Kept = Record<string, unknown>;
export type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "terminall.last-agents";
const MAX = 200;                  // workspaces remembered
const slot = (what: Starts, workspace = ""): string => `${what}:${workspace}`;

function read(store: Store): Kept {
  try {
    const kept: unknown = JSON.parse(store.getItem(KEY) ?? "{}");
    return typeof kept === "object" && kept !== null && !Array.isArray(kept) ? kept as Kept : {};
  } catch {
    return {};
  }
}

/** The agent to start, of the `offered` ones; null when none is. */
export function agentFor(what: Starts, workspace: string | undefined, offered: readonly AgentId[], store: Store = localStorage): AgentId | null {
  const kept = read(store);
  const last = [kept[slot(what, workspace)], kept[slot(what)]].find((a): a is AgentId => isAgentId(a) && offered.includes(a));
  return last ?? AGENT_IDS.find((a) => offered.includes(a)) ?? null;
}

export function rememberAgent(what: Starts, workspace: string | undefined, agent: AgentId, store: Store = localStorage): void {
  const { [slot(what, workspace)]: _old, [slot(what)]: _any, ...rest } = read(store);
  const kept = [...Object.entries(rest).slice(-MAX), [slot(what, workspace), agent], [slot(what), agent]];
  try { store.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* it starts with the first one next time */ }
}

/** The agents whose name has what was typed. */
export const named = (agents: readonly AgentId[], query: string): AgentId[] =>
  agents.filter((a) => AGENTS[a].name.toLowerCase().includes(query.trim().toLowerCase()));
