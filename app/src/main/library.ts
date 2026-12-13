// The Library and project presets in the main process: library.json and presets.json (next to config.toml),
// read once and saved after every change. Using an entry only returns text for the message field; opening a
// preset only returns its plan: the window opens the tabs. What is open comes from the dashboard's thread.
import { dirname, join } from "node:path";
import type { ChainReply, EntryDraft, LibraryView, PreviewReply, SaveReply, StageReply } from "@shared/library";
import type { OpenNow, RowInfo } from "@shared/openNow";
import type { PlanRow, PresetsView, TabLabel } from "@shared/presets";
import { defaultConfigPath } from "../core/config/configFile";
import { cleanLayout } from "../core/config/windowLayout";
import { Library } from "../core/library/library";
import { render } from "../core/library/params";
import { planPreset, presetFromOpen, type OpenNow as PlanOpenNow } from "../core/library/presetPlan";
import { Presets } from "../core/library/presets";
import { problemText } from "@shared/problems";

/** Where the two files live: beside config.toml, as the Python app keeps them. */
export function libraryPaths(home: string, xdgConfigHome?: string): { library: string; presets: string } {
  const folder = dirname(defaultConfigPath(home, xdgConfigHome));
  return { library: join(folder, "library.json"), presets: join(folder, "presets.json") };
}

/** What the service asks the dashboard's thread. */
export interface OpenSource {
  row(sid: string): Promise<RowInfo | null>;
  openNow(): Promise<OpenNow>;
}

const CHAIN_ONLY = "A chain makes task cards in General Agent Chat; it doesn't go into the message field.";
const values = (raw: unknown): Record<string, unknown> => (typeof raw === "object" && raw !== null ? raw as Record<string, unknown> : {});

export class LibraryService {
  private readonly library: Library;
  private readonly presets: Presets;
  private problems: string[];

  /** `paths` null: nothing is saved (changes last until the app quits). */
  constructor(paths: { library: string; presets: string } | null, home: string, private readonly source: OpenSource) {
    this.library = new Library(paths?.library ?? null);
    this.presets = new Presets(paths?.presets ?? null, { home, cleanLayout });
    this.problems = [...this.library.problems, ...this.presets.problems];
  }

  /** The entries; the files' problems come with the first view only. */
  view(): LibraryView {
    const problems = this.problems;
    this.problems = [];
    return { entries: this.library.view(), saved: Boolean(this.library.path), problems };
  }

  save(draft: EntryDraft): SaveReply {
    const { entry, error } = this.library.put(draft);
    if (!entry) return { error };
    return error ? { id: entry.id, error } : { id: entry.id };
  }

  remove(id: string): { error?: string } {
    const error = this.library.delete(String(id));
    return error ? { error } : {};
  }

  preview(id: string, raw: unknown): PreviewReply {
    const entry = this.library.find(String(id));
    if (!entry) return { error: "No such entry." };
    if (entry.kind === "chain") return { error: CHAIN_ONLY };
    return render(entry.text, values(raw));
  }

  /** The entry's text checked against the selected row: a prompt needs an open session, a command a terminal. */
  async stage(id: string, raw: unknown, sid: string | null): Promise<StageReply> {
    const entry = this.library.find(String(id));
    if (!entry) return { error: "No such entry." };
    const { text, missing } = render(entry.text, values(raw));
    if (missing.length) return { error: `Fill in: ${missing.join(", ")}` };
    if (entry.kind === "chain") return { error: CHAIN_ONLY };
    if (entry.kind === "command") {
      // the sessions table lists Claude Code and Codex sessions only, so no row is a plain terminal yet
      return { error: "This is a shell command: select a terminal row for it (a Claude or Codex session would read it as a prompt)." };
    }
    let session: RowInfo | null;
    try {
      session = sid ? await this.source.row(String(sid)) : null;
    } catch (e) {
      return { error: `Couldn't check the selected row: ${problemText(e)}` };
    }
    if (!session?.live) {
      return { error: "This is a prompt: select an open Claude Code or Codex session (a terminal would run it as a command)." };
    }
    return { text, target: session.name };
  }

  /** A chain template's steps with its parameters filled in (General Agent Chat makes the cards). */
  chain(id: string, raw: unknown): ChainReply {
    const { steps, missing, error } = this.library.chainSteps(String(id), values(raw));
    if (!steps) return { error };
    if (missing.length) return { error: `Fill in: ${missing.join(", ")}` };
    return { steps };
  }

  async presetsView(tabs: TabLabel[]): Promise<PresetsView> {
    const open = await this.open(tabs);
    const plans: Record<string, PlanRow[]> = {};
    for (const p of this.presets.presets) plans[p.id] = planPreset(p, open);
    return { presets: this.presets.view(), plans, saved: Boolean(this.presets.path) };
  }

  /** A preset of every open session and plain terminal (the window has no layout to save with it yet). */
  async presetFromOpen(name: string, tabs: TabLabel[]): Promise<{ id?: string; error?: string }> {
    const preset = presetFromOpen(this.presets.newId(), String(name ?? ""), await this.open(tabs), null);
    if (!preset.items.length) return { error: "Nothing is open to save." };
    const error = this.presets.put(preset);
    return error ? { id: preset.id, error } : { id: preset.id };
  }

  presetDelete(id: string): { error?: string } {
    const error = this.presets.delete(String(id));
    return error ? { error } : {};
  }

  async presetPlan(id: string, tabs: TabLabel[]): Promise<{ name: string; rows: PlanRow[] } | { error: string }> {
    const preset = this.presets.find(String(id));
    if (!preset) return { error: "No such preset." };
    return { name: preset.name, rows: planPreset(preset, await this.open(tabs)) };
  }

  /** What is open, as planning wants it: sessions by id, and terminals named as their tabs. */
  private async open(tabs: TabLabel[]): Promise<PlanOpenNow> {
    const now = await this.source.openNow();
    const label = new Map((Array.isArray(tabs) ? tabs : []).map((t) => [String(t?.id), String(t?.label ?? "")]));
    return {
      sessions: now.sessions.map((s) => ({ key: s.sid, agent: s.agent, cwd: s.cwd, name: s.name, live: s.live })),
      terminals: now.terminals.map((t) => ({ key: t.id, cwd: t.cwd, label: label.get(t.id) || "Terminal" })),
    };
  }
}
