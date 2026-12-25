// Asks each agent's CLI which models it offers: Grok over its agent protocol (or `grok models`), Claude Code through
// its SDK, Codex through its server. Each discovery has a time limit and always closes the process or query it opened.
import { spawn } from "node:child_process";
import type { AgentModel } from "@shared/agentModels";
import { MODEL_NAME } from "../config/agentSettings";
import { serverWire } from "../drivers/codex/codexEngine";
import { RpcConnection, type LineWire, type RpcHandlers } from "../drivers/rpc";
import { ACP_VERSION } from "../drivers/grok/grokEngine";
import { grokWire } from "../drivers/grok/grokWire";
import type { CliResult } from "./cli";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Seconds a discovery may take. */
export const DISCOVERY_TIMEOUT = 20;
const MAX_PAGES = 20;
const MAX_MODELS = 64;

export class DiscoveryError extends Error {}

/** Runs `work`, giving up after `seconds`; `close` runs either way. */
async function bounded<T>(what: string, seconds: number, close: () => void, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DiscoveryError(`${what} didn't list its models within ${seconds} seconds.`)), seconds * 1000);
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
    close();
  }
}

/** One listed model, or null when its id isn't one a CLI takes. */
function model(id: unknown, label: unknown, isDefault: boolean, efforts?: unknown): AgentModel | null {
  const name = str(id).trim();
  if (!MODEL_NAME.test(name)) return null;
  const shown = str(label).replace(/\s+/g, " ").trim().slice(0, 80) || name;
  const out: AgentModel = { id: name, label: shown, isDefault };
  if (Array.isArray(efforts)) {
    const list = [...new Set(efforts.filter((e): e is string => typeof e === "string" && /^[a-z]{1,16}$/.test(e)))];
    if (list.length) out.efforts = list;
  }
  return out;
}

/** The models, each id once, a well-formed list or an error. */
function listed(what: string, models: (AgentModel | null)[]): AgentModel[] {
  const seen = new Set<string>();
  const out = models.filter((m): m is AgentModel => !!m && !seen.has(m.id) && !!seen.add(m.id)).slice(0, MAX_MODELS);
  if (!out.length) throw new DiscoveryError(`${what} listed no models.`);
  return out;
}

/** Handlers for a discovery connection: nothing the CLI asks is answered (no permission is ever given). */
function silent(): RpcHandlers {
  return { notification: () => undefined, request: () => Promise.reject(new Error("terminALL only lists models here.")), closed: () => undefined };
}

// ---------------------------------------------------------------------------- Grok

export interface GrokDiscovery {
  /** Opens `grok agent stdio` in `cwd` with its own default model. */
  open: (cwd: string) => LineWire;
  /** Runs `grok models` (the last resort). */
  runModels?: () => Promise<CliResult>;
  cwd: string;
  version: string;
  timeout?: number;
}

/** Models from the Agent Client Protocol's model state: availableModels (modelId, name) and currentModelId. */
function acpModels(state: unknown): AgentModel[] {
  const s = obj(state);
  const current = str(s.currentModelId);
  return (Array.isArray(s.availableModels) ? s.availableModels : [])
    .map((m) => model(obj(m).modelId, obj(m).name, str(obj(m).modelId) === current))
    .filter((m): m is AgentModel => !!m);
}

/** Grok's models: from its agent's initialize answer, else from a new session's, else from `grok models`. */
export async function discoverGrok(d: GrokDiscovery): Promise<AgentModel[]> {
  let problem = "";
  try {
    const rpc = new RpcConnection(d.open(d.cwd), silent(), "Grok");
    const found = await bounded("Grok", d.timeout ?? DISCOVERY_TIMEOUT, () => rpc.close(), async () => {
      const hello = obj(await rpc.request("initialize", {
        protocolVersion: ACP_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "terminall", title: "terminALL", version: d.version },
      }));
      const offered = acpModels(obj(obj(hello._meta).modelState));
      if (offered.length) return offered;
      const session = obj(await rpc.request("session/new", { cwd: d.cwd, mcpServers: [] }));
      return acpModels(session.models);
    });
    if (found.length) return listed("Grok", found);
    problem = "Grok listed no models.";
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  if (d.runModels) {
    const run = await d.runModels();
    const rows = run.code === 0 ? parseGrokModels(run.stdout) : [];
    if (rows.length) return rows;
  }
  throw new DiscoveryError(problem || "Grok listed no models.");
}

const GROK_ROW = /^(\*\s*)?(grok(?:-[a-z0-9.]+)+)(?:\s+(.*))?$/;
const DEFAULT_MARK = /\s*[([](?:default|current)[)\]]\s*/i;

/** The well-formed rows of `grok models`: a Grok model's id ("grok-4", "grok-code-fast-1") first (a leading "*" or a "(default)" marks the default),
 *  then its name. Headers and any other line are left out. */
export function parseGrokModels(text: string): AgentModel[] {
  const rows: (AgentModel | null)[] = [];
  for (const raw of text.split("\n").slice(0, 200)) {
    const row = GROK_ROW.exec(raw.trim());
    if (!row) continue;
    const rest = (row[3] ?? "").trim();
    rows.push(model(row[2], rest.replace(DEFAULT_MARK, " ").trim(), !!row[1] || DEFAULT_MARK.test(rest)));
  }
  try {
    return listed("Grok", rows);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------- Claude Code

/** The part of the SDK's query a discovery uses. */
export interface ModelQueryHandle {
  supportedModels(): Promise<unknown[]>;
  close?(): void;
}
export type ModelQuery = (params: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => ModelQueryHandle;

export interface ClaudeDiscovery {
  load: () => Promise<ModelQuery>;
  /** The SDK's own executable when "". */
  executable: string;
  env: Record<string, string>;
  cwd: string;
  timeout?: number;
}

/** Input that sends nothing: the query stays open for its control requests until it is closed. */
function noTurns(): { input: AsyncIterable<unknown>; end: () => void } {
  let end: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => { end = resolve; });
  return {
    input: { [Symbol.asyncIterator]: () => ({ next: async () => { await ended; return { value: undefined, done: true }; } }) },
    end,
  };
}

/** Claude Code's models, from a query with no tools that is closed before any turn. */
export async function discoverClaude(d: ClaudeDiscovery): Promise<AgentModel[]> {
  const start = await d.load();
  const stop = new AbortController();
  const { input, end } = noTurns();
  const query = start({
    prompt: input,
    options: {
      cwd: d.cwd, env: d.env, abortController: stop,
      tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false,
      extraArgs: { "disable-slash-commands": null },
      ...(d.executable ? { pathToClaudeCodeExecutable: d.executable } : {}),
    },
  });
  const close = () => {
    end();
    try { query.close?.(); } catch { /* already closed */ }
    stop.abort();
  };
  const rows = await bounded("Claude Code", d.timeout ?? DISCOVERY_TIMEOUT, close, () => query.supportedModels());
  if (!Array.isArray(rows)) throw new DiscoveryError("Claude Code's model list wasn't readable.");
  // its "default" row is what no model argument runs (CLI_DEFAULT): left out, the model it stands for marked instead
  const standsFor = str(rows.map(obj).find((m) => m.value === "default")?.resolvedModel);
  let marked = false;
  return listed("Claude Code", rows.map(obj).filter((m) => m.value !== "default").map((m) => {
    const isDefault = !marked && !!standsFor && str(m.resolvedModel) === standsFor;
    marked ||= isDefault;
    const row = model(m.value, m.displayName, isDefault, m.supportedEffortLevels);
    return row && m.overflow === true ? { ...row, older: true as const } : row;
  }));
}

// ---------------------------------------------------------------------------- Codex

export interface CodexDiscovery {
  /** Opens `codex app-server` in `cwd`. */
  open: (cwd: string) => LineWire;
  cwd: string;
  version: string;
  timeout?: number;
}

/** Codex's models from its server's model/list, every page, hidden ones left out. */
export async function discoverCodex(d: CodexDiscovery): Promise<AgentModel[]> {
  const rpc = new RpcConnection(d.open(d.cwd), silent());
  return bounded("Codex", d.timeout ?? DISCOVERY_TIMEOUT, () => rpc.close(), async () => {
    await rpc.request("initialize", { clientInfo: { name: "terminall", title: "terminALL", version: d.version },
      capabilities: { experimentalApi: false, requestAttestation: false } });
    rpc.notify("initialized");
    const rows: (AgentModel | null)[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const reply = obj(await rpc.request("model/list", { includeHidden: false, ...(cursor ? { cursor } : {}) }));
      if (!Array.isArray(reply.data)) throw new DiscoveryError("Codex's model list wasn't readable.");
      for (const r of reply.data) {
        const m = obj(r);
        if (m.hidden === true) continue;
        const efforts = (Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts : []).map((e) => obj(e).reasoningEffort);
        rows.push(model(str(m.id) || m.model, m.displayName, m.isDefault === true, efforts));
      }
      cursor = str(reply.nextCursor) || null;
      if (!cursor || seen.has(cursor)) break;
      seen.add(cursor);
    }
    return listed("Codex", rows);
  });
}

// ---------------------------------------------------------------------------- the real CLIs

/** Starts a CLI with pipes, in `env` (the subscription's environment, without API credentials). */
const startIn = (env: Record<string, string>) => (command: string, args: string[], cwd: string) =>
  spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });

export const grokOpener = (executable: string, env: Record<string, string>) => {
  const open = grokWire(executable, startIn(env));
  return (cwd: string) => open(cwd, "");
};

export const codexOpener = (executable: string, env: Record<string, string>) => serverWire(executable, startIn(env));
