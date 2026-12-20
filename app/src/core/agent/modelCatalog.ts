// The one list of models each agent's CLI offers, shared by everything that asks: discovered from the CLI, one
// discovery at a time per agent, a good list kept for a few minutes. A changed executable starts over. When discovery
// fails the last good list stays, marked stale; with no list at all only the CLI's own default is offered.
import { realpathSync, statSync } from "node:fs";
import { MODEL_PROVIDERS, type AgentModel, type ModelProvider, type ProviderModels } from "@shared/agentModels";
import type { CliTools } from "./cli";
import { codexOpener, discoverClaude, discoverCodex, discoverGrok, grokOpener, type ModelQuery } from "./modelDiscovery";

/** Which executable runs an agent: its path and its version. */
export interface CliIdentity {
  path: string;
  version: string;
}

export interface CatalogDeps {
  discover: Record<ModelProvider, (cli: CliIdentity) => Promise<AgentModel[]>>;
  /** The agent's executable, or null when it isn't installed. */
  locate: (provider: ModelProvider) => CliIdentity | null;
  clock: () => number;          // seconds
  /** Seconds a discovered list is good for. */
  ttl?: number;
  /** Seconds after a failed discovery before the next is tried (so an offline CLI doesn't slow every caller). */
  retryAfter?: number;
}

export const MODELS_TTL = 300;
export const RETRY_AFTER = 60;

interface Entry {
  key: string;
  models: AgentModel[] | null;   // the last good list
  at: number;                    // when it was discovered
  failedAt: number;              // when discovery last failed (0: it didn't)
  problem: string;
}

const keyOf = (cli: CliIdentity): string => `${cli.path}\n${cli.version}`;

export class ModelCatalog {
  private readonly entries = new Map<ModelProvider, Entry>();
  private readonly running = new Map<ModelProvider, { key: string; run: Promise<void> }>();

  constructor(private readonly deps: CatalogDeps) {}

  /** The provider's models. A list older than the TTL is given at once while a new one is discovered in the
   *  background; only a caller with no list yet waits for discovery. */
  async list(provider: ModelProvider): Promise<ProviderModels> {
    const cli = this.deps.locate(provider);
    const entry = this.current(provider, cli);
    if (!cli || !entry) return this.view(provider, null);
    const now = this.deps.clock();
    const fresh = entry.models && now - entry.at < (this.deps.ttl ?? MODELS_TTL);
    const resting = entry.failedAt && now - entry.failedAt < (this.deps.retryAfter ?? RETRY_AFTER);
    if (fresh || resting) return this.view(provider, entry);
    const run = this.refresh(provider, cli, entry);
    if (!entry.models) await run;
    return this.view(provider, entry);
  }

  /** The discovery for this executable: the one already running, else a new one. */
  private refresh(provider: ModelProvider, cli: CliIdentity, entry: Entry): Promise<void> {
    const running = this.running.get(provider);
    if (running && running.key === entry.key) return running.run;
    const run = this.discover(provider, cli, entry).finally(() => {
      if (this.running.get(provider)?.run === run) this.running.delete(provider);
    });
    this.running.set(provider, { key: entry.key, run });
    return run;
  }

  /** Every provider's models. */
  async lists(): Promise<Record<ModelProvider, ProviderModels>> {
    const all = await Promise.all(MODEL_PROVIDERS.map((p) => this.list(p)));
    return Object.fromEntries(all.map((l) => [l.provider, l])) as Record<ModelProvider, ProviderModels>;
  }

  /** Forgets the lists (one provider's, or all). */
  clear(provider?: ModelProvider): void {
    if (provider) this.entries.delete(provider);
    else this.entries.clear();
  }

  /** The provider's entry for this executable (`cli` given: a new one when it changed, none when it is missing). */
  private current(provider: ModelProvider, cli?: CliIdentity | null): Entry | null {
    if (cli === undefined) return this.entries.get(provider) ?? null;
    if (!cli) { this.entries.delete(provider); return null; }
    const key = keyOf(cli);
    let entry = this.entries.get(provider);
    if (!entry || entry.key !== key) {
      entry = { key, models: null, at: 0, failedAt: 0, problem: "" };
      this.entries.set(provider, entry);
    }
    return entry;
  }

  private async discover(provider: ModelProvider, cli: CliIdentity, entry: Entry): Promise<void> {
    try {
      const models = await this.deps.discover[provider](cli);
      if (!models.length) throw new Error("It listed no models.");
      Object.assign(entry, { models, at: this.deps.clock(), failedAt: 0, problem: "" });
    } catch (e) {
      Object.assign(entry, { failedAt: this.deps.clock(), problem: e instanceof Error ? e.message : String(e) });
    }
  }

  private view(provider: ModelProvider, entry: Entry | null): ProviderModels {
    if (!entry) return { provider, status: "unavailable", models: [], checkedAt: 0, problem: "" };
    const status = !entry.models ? "default-only" : entry.failedAt ? "stale" : "ready";
    return { provider, status, models: entry.models ? [...entry.models] : [], checkedAt: entry.at, problem: entry.problem };
  }
}

// ---------------------------------------------------------------------------- the real CLIs

export interface CliSources {
  /** The executables terminALL ships ("" for Claude Code: the SDK's own) and the user's own; missing: found on PATH. */
  executables?: { claude: string; codex: string; grok: string };
  tools: Pick<CliTools, "find" | "run">;
  loadClaude: () => Promise<ModelQuery>;
  env: Record<string, string>;
  /** An empty folder to run in, so a discovery never shows as one of your sessions. */
  cwd: () => string;
  version: string;
}

/** An executable's version as its file shows it (size and change time): an update replaces the file. */
function build(path: string): string {
  try {
    const s = statSync(realpathSync(path));
    return `${s.size}:${Math.floor(s.mtimeMs)}`;
  } catch {
    return "";
  }
}

/** Discovery and location through the real CLIs. */
export function cliSources(s: CliSources): Pick<CatalogDeps, "discover" | "locate"> {
  const where = (provider: ModelProvider): string => {
    if (provider === "claude") return s.executables?.claude ?? "";
    return s.executables?.[provider] || s.tools.find(provider) || "";
  };
  return {
    locate: (provider) => {
      const path = where(provider);
      if (provider === "claude" && !path) return { path: "", version: "sdk" };       // the SDK's own executable
      const version = path ? build(path) : "";
      return version ? { path, version } : null;
    },
    discover: {
      claude: (cli) => discoverClaude({ load: s.loadClaude, executable: cli.path, env: s.env, cwd: s.cwd() }),
      codex: (cli) => discoverCodex({ open: codexOpener(cli.path, s.env), cwd: s.cwd(), version: s.version }),
      grok: (cli) => discoverGrok({
        open: grokOpener(cli.path, s.env), cwd: s.cwd(), version: s.version,
        runModels: () => s.tools.run([cli.path, "models"], s.cwd(), 15),
      }),
    },
  };
}
