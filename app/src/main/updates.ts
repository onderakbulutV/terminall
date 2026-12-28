// Looks for a newer terminALL once a day and installs it when you ask: the list of releases is a small file beside the
// newest download on GitHub, and nothing else is downloaded until you say so. macOS's own updater (Squirrel, in
// Electron) downloads and replaces the app, and only takes one signed by the same developer as this copy.
import { REPO_URL, type UpdateState } from "@shared/updates";
import { compareVersions } from "@shared/versions";
import { isObject, num, obj, str } from "../core/json";

export const FEED_URL = `${REPO_URL}/releases/latest/download/update.json`;
const FIRST_MS = 15_000, LOOK_MS = 60 * 60_000, DAY_MS = 24 * LOOK_MS;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export interface Installer {
  /** Downloads the version the list names and gets it ready; fails when it can't be trusted or fetched. */
  download(feed: string): Promise<void>;
  /** Quits, installs and opens again. */
  restart(): void;
}

export interface UpdateDeps {
  current: string;
  /** This copy may update itself (false: development, the demo). */
  on: boolean;
  /** It can't be replaced where it is. */
  byHand: boolean;
  /** Settings: look by itself. */
  automatic(): boolean;
  /** The list of releases; null when there is none. */
  feed(url: string): Promise<unknown>;
  installer: Installer;
  changed(state: UpdateState): void;
  now?: () => number;
}

/** The newer version a list of releases names, null when there is none or the list isn't as expected. */
export function newerIn(feed: unknown, current: string): { version: string; size: number } | null {
  if (!isObject(feed)) return null;
  const version = str(feed.currentRelease);
  if (!VERSION.test(version) || compareVersions(version, current) <= 0) return null;
  const release = (Array.isArray(feed.releases) ? feed.releases : []).map(obj).find((r) => r.version === version);
  const to = obj(release?.updateTo);
  if (!str(to.url).startsWith(`${REPO_URL}/releases/download/v${version}/`)) return null;
  return { version, size: Math.max(0, num(to.size)) };
}

export class Updates {
  private state: UpdateState;
  private looked = -Infinity;
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(private readonly deps: UpdateDeps) {
    this.state = { phase: deps.on ? "idle" : "off", current: deps.current, version: "", size: 0, byHand: deps.byHand };
  }

  get now(): UpdateState {
    return this.state;
  }

  /** Looks soon after the start, then once a day while terminALL is open (a Mac that slept looks when it wakes). */
  start(): void {
    if (!this.deps.on) return;
    const look = () => {
      if (this.deps.automatic() && this.clock() - this.looked >= DAY_MS) void this.check();
    };
    this.timers = [setTimeout(look, FIRST_MS), setInterval(look, LOOK_MS)];
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
  }

  /** Looks for a newer version; a text when it couldn't. */
  async check(): Promise<string> {
    if (this.state.phase === "off") return "This copy doesn't update itself.";
    if (this.state.phase !== "idle" && this.state.phase !== "available") return "";
    const before = this.state;
    this.looked = this.clock();
    this.set({ phase: "checking" });
    try {
      const found = newerIn(await this.deps.feed(FEED_URL), this.deps.current);
      this.set(found ? { phase: "available", ...found } : { phase: "idle", version: "", size: 0 });
      return "";
    } catch {
      this.set(before);
      return "Couldn't reach GitHub. Check your connection and try again.";
    }
  }

  async download(): Promise<string> {
    if (this.state.phase !== "available" || this.state.byHand) return "";
    this.set({ phase: "downloading" });
    try {
      await this.deps.installer.download(FEED_URL);
      this.set({ phase: "ready" });
      return "";
    } catch (e) {
      console.error("Update:", e);
      this.set({ phase: "available" });
      return "The update couldn't be downloaded or checked. Try again, or download it from its page.";
    }
  }

  restart(): void {
    if (this.state.phase === "ready") this.deps.installer.restart();
  }

  private clock(): number {
    return (this.deps.now ?? Date.now)();
  }

  private set(change: Partial<UpdateState>): void {
    this.state = { ...this.state, ...change };
    this.deps.changed(this.state);
  }
}
