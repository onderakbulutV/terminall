// The coding agents terminALL knows: one entry each, from which the menus, the search, the overview, chats, agents and
// Settings take what they offer. To add an agent, add its entry here; the compiler and agents.test.ts then name what
// else it needs: its mark (renderer/components/ProviderMark.tsx) and, for what its entry says it can do, its session
// reader (core/readers.ts), its chat driver (main/chat/chatIpc.ts) and its package (core/agent/agentPackages.ts).

export interface AgentInfo {
  /** "Claude Code", and its short name where there is little room. */
  name: string;
  short: string;
  /** What is typed into a terminal to start it, and to continue one of its sessions (none: it can't). */
  command: string;
  resume?: (session: string) => string;
  /** Its own commands that sign it in with a subscription, and out ("{exe}": where it is). */
  signIn: string;
  signOut: string;
  /** terminALL can chat with it. */
  chats: boolean;
  /** terminALL can install it; the user installs any other one, as `help` says. */
  installs: boolean;
  help?: string;
  /** Where the user's own installer puts it, from the home folder, so it is used at once when it appears there. */
  home?: string;
  /** The subscription it runs on ("ChatGPT"). */
  plan: string;
  /** Its sessions' cost is estimated, as its transcripts and prices are known. */
  priced: boolean;
  /** The colour of its name in the sessions table. */
  tone: "accent" | "ok" | "bright";
}

const LIST = {
  claude: {
    name: "Claude Code", short: "Claude", command: "claude", resume: (id: string) => `claude --resume ${id}`,
    signIn: "{exe} auth login --claudeai", signOut: "{exe} auth logout",
    chats: true, installs: true, plan: "Claude", priced: true, tone: "accent",
  },
  codex: {
    name: "Codex", short: "Codex", command: "codex", resume: (id: string) => `codex resume ${id}`,
    signIn: "{exe} login", signOut: "{exe} logout",
    chats: true, installs: true, plan: "ChatGPT", priced: false, tone: "ok",
  },
  grok: {
    name: "Grok", short: "Grok", command: "grok", resume: (id: string) => `grok --resume ${id}`,
    signIn: "{exe} login", signOut: "{exe} logout",
    chats: false, installs: false, help: "https://docs.x.ai/build/overview", home: ".grok/bin/grok", plan: "Grok", priced: false, tone: "bright",
  },
} as const satisfies Record<string, AgentInfo>;

export type AgentId = keyof typeof LIST;
type Which<Can extends "chats" | "installs"> = { [K in AgentId]: (typeof LIST)[K][Can] extends true ? K : never }[AgentId];
/** An agent terminALL can chat with. */
export type ChatAgent = Which<"chats">;
/** An agent terminALL can install. */
export type PackagedAgent = Which<"installs">;

export const AGENTS: Readonly<Record<AgentId, AgentInfo>> = LIST;
export const AGENT_IDS = Object.keys(LIST) as AgentId[];
export const CHAT_AGENTS = AGENT_IDS.filter((a) => AGENTS[a].chats) as ChatAgent[];
export const PACKAGED_AGENTS = AGENT_IDS.filter((a) => AGENTS[a].installs) as PackagedAgent[];

export const isAgentId = (v: unknown): v is AgentId => typeof v === "string" && Object.hasOwn(LIST, v);
export const isChatAgent = (v: unknown): v is ChatAgent => isAgentId(v) && AGENTS[v].chats;
export const isPackaged = (v: unknown): v is PackagedAgent => isAgentId(v) && AGENTS[v].installs;

/** An agent's name, in full or short; what isn't an agent is shown as it is. */
export const agentName = (agent: string): string => (isAgentId(agent) ? AGENTS[agent].name : agent);
export const agentShort = (agent: string): string => (isAgentId(agent) ? AGENTS[agent].short : agent);

/** An agent as the settings name it where it supervises (Claude Code's saved name is older than this list). */
export type SupervisorId = Exclude<AgentId, "claude"> | "claude-code";
export const supervisorId = (agent: AgentId): SupervisorId => (agent === "claude" ? "claude-code" : agent);
export const SUPERVISOR_IDS = AGENT_IDS.map(supervisorId);
export const supervisorAgent = (id: string): AgentId | null => AGENT_IDS.find((a) => supervisorId(a) === id) ?? null;

/** What a new terminal can start: an agent, or only the shell. */
export type StartKind = AgentId | "terminal";
export const START_KINDS: readonly StartKind[] = [...AGENT_IDS, "terminal"];
export const isStartKind = (v: unknown): v is StartKind => v === "terminal" || isAgentId(v);
export const kindName = (kind: string): string => (kind === "terminal" ? "Terminal" : agentName(kind));
