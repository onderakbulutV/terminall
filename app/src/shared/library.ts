// The Library and project presets: what the window shows and sends, and the calls it makes. library.json and
// presets.json sit next to config.toml and are read and written only by the main process.
import type { LaunchRow, PlanRow, PresetsView, TabLabel } from "./presets";

export type EntryKind = "prompt" | "command";

export interface EntryParam {
  name: string;
  /** null when it has no default. */
  default: string | null;
}

/** A saved prompt or command, with its {{parameters}}. */
export interface LibraryEntry {
  id: string;
  name: string;
  kind: EntryKind;
  text: string;
  description: string;
  tags: string[];
  params: EntryParam[];
}

export interface LibraryView {
  entries: LibraryEntry[];
  /** False: changes last until the app quits. */
  saved: boolean;
  /** What was wrong with library.json or presets.json when they were read (told once). */
  problems: string[];
}

/** An entry as the editor sends it (no id: a new one). */
export interface EntryDraft {
  id?: string;
  name: string;
  kind: EntryKind;
  text: string;
  description: string;
}

/** Filled-in parameter values, by name. */
export type ParamValues = Record<string, string>;

export type SaveReply = { id: string; error?: string } | { id?: undefined; error: string };
export type PreviewReply = { text: string; missing: string[] } | { error: string };
/** The text for the message field and the row it was checked for (named for the user), or why not. */
export type StageReply = { text: string; target: string } | { error: string };

export const LibraryChannel = {
  view: "library:view",
  save: "library:save",
  remove: "library:delete",
  preview: "library:preview",
  stage: "library:stage",
  presets: "presets:view",
  presetFromOpen: "presets:from-open",
  presetDelete: "presets:delete",
  presetPlan: "presets:plan",
} as const;

export interface LibraryApi {
  view(): Promise<LibraryView>;
  save(entry: EntryDraft): Promise<SaveReply>;
  remove(id: string): Promise<{ error?: string }>;
  /** Exactly the line the entry would put in the message field, and what still needs a value. */
  preview(id: string, values: ParamValues): Promise<PreviewReply>;
  /** The entry's text, checked against the selected row `sid` (nothing is typed). */
  stage(id: string, values: ParamValues, sid: string | null): Promise<StageReply>;
  /** `tabs`: the app's terminal tabs, named as shown (a preset keeps a terminal's name). */
  presets(tabs: TabLabel[]): Promise<PresetsView>;
  presetFromOpen(name: string, tabs: TabLabel[]): Promise<{ id?: string; error?: string }>;
  presetDelete(id: string): Promise<{ error?: string }>;
  /** The preset's plan made again now (a window opened meanwhile is reused), to open what it says. */
  presetPlan(id: string, tabs: TabLabel[]): Promise<{ name: string; rows: PlanRow[] } | { error: string }>;
}

export type { LaunchRow, PlanRow, PresetsView, TabLabel };
