// The Claude Code and Codex terminALL runs: the user's own copy when it is new enough, else the one terminALL keeps
// in a folder of its own. That folder is known before anything is in it, so a copy installed while the app runs is
// used at once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentInstall } from "@shared/agentInstalls";
import { PACKAGED_AGENTS, type PackagedAgent } from "@shared/agents";
import { compareVersions } from "@shared/versions";
import { AGENT_PACKAGES, type AgentPackage } from "../core/agent/agentPackages";
import { isExecutable } from "../core/agent/cli";
import { ownCli, type OwnCli } from "../core/agent/ownCli";
import { ABOUT, downloadPackage, removeLeftovers, type Fetch } from "./agentDownload";

export interface AgentClisOptions {
  /** Where terminALL's own copies go. */
  root: string;
  home: string;
  path: string;
  fetch: Fetch;
  changed(installs: AgentInstall[]): void;
  packages?: Record<PackagedAgent, AgentPackage>;
  /** The demo runs no agent: everything reads as installed, and nothing is downloaded. */
  demo?: boolean;
}

interface Download {
  stop: AbortController;
  state: "downloading" | "unpacking";
  progress: number;
}

export class AgentClis {
  private readonly packages: Record<PackagedAgent, AgentPackage>;
  /** Decided once, so everything in one run of the app uses the same copy. */
  private readonly own = new Map<PackagedAgent, OwnCli | null>();
  private readonly downloads = new Map<PackagedAgent, Download>();
  private toldAt = 0;

  constructor(private readonly options: AgentClisOptions) {
    this.packages = options.packages ?? AGENT_PACKAGES;
    if (!options.demo) removeLeftovers(options.root);
  }

  /** The path to run, whether or not there is a copy there yet. */
  executable(agent: PackagedAgent): string {
    if (!this.own.has(agent)) this.own.set(agent, this.options.demo ? null : this.look(agent).found);
    return this.own.get(agent)?.path ?? join(this.folder(agent), this.packages[agent].executable);
  }

  list(): AgentInstall[] {
    return PACKAGED_AGENTS.map((agent) => this.view(agent));
  }

  /** Downloads terminALL's copy, or its update. Returns what went wrong, "" when nothing did or it was cancelled. */
  async install(agent: PackagedAgent): Promise<unknown> {
    if (this.options.demo || this.downloads.has(agent)) return "";
    const pkg = this.packages[agent];
    const download: Download = { stop: new AbortController(), state: "downloading", progress: 0 };
    this.downloads.set(agent, download);
    this.tell();
    try {
      await downloadPackage(pkg, this.folder(agent), {
        fetch: this.options.fetch, signal: download.stop.signal,
        progress: (bytes) => {
          download.progress = Math.min(1, bytes / pkg.size);
          if (Date.now() - this.toldAt > 200) this.tell();
        },
        unpacking: () => { download.state = "unpacking"; this.tell(); },
      });
      return "";
    } catch (e) {
      return download.stop.signal.aborted ? "" : e;
    } finally {
      this.downloads.delete(agent);
      this.tell();
    }
  }

  cancel(agent: PackagedAgent): void {
    this.downloads.get(agent)?.stop.abort();
  }

  private folder(agent: PackagedAgent): string {
    return join(this.options.root, agent);
  }

  private look(agent: PackagedAgent) {
    return ownCli(agent, this.packages[agent].version, this.options.path, this.options.home);
  }

  /** The version of terminALL's own copy, "" when there is none. */
  private kept(agent: PackagedAgent): string {
    try {
      const { version } = JSON.parse(readFileSync(join(this.folder(agent), ABOUT), "utf8")) as { version?: unknown };
      return typeof version === "string" && isExecutable(join(this.folder(agent), this.packages[agent].executable)) ? version : "";
    } catch {
      return "";
    }
  }

  private view(agent: PackagedAgent): AgentInstall {
    const { size, version: latest } = this.packages[agent];
    const base: AgentInstall = { agent, state: "missing", own: false, version: "", update: "", tooOld: "", progress: 0, size };
    if (this.options.demo) return { ...base, state: "ready", version: latest };
    const download = this.downloads.get(agent);
    if (download) return { ...base, state: download.state, progress: download.progress };
    const running = this.executable(agent), own = this.own.get(agent), kept = this.kept(agent);
    if (own && isExecutable(running)) return { ...base, state: "ready", own: true, version: own.version };
    if (!own && kept) return { ...base, state: "ready", version: kept, update: compareVersions(kept, latest) < 0 ? latest : "" };
    const now = this.look(agent);
    if (now.found || kept) return { ...base, state: "restart", own: Boolean(now.found), version: now.found?.version ?? kept };
    return { ...base, tooOld: now.tooOld };
  }

  private tell(): void {
    this.toldAt = Date.now();
    this.options.changed(this.list());
  }
}
