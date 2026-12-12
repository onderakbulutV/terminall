// A project preset: the windows a piece of work needs (folders, and whether each runs Claude Code, Codex
// or a plain shell) and the dashboard layout that goes with them.
import { isAbsolute, posix } from "node:path";
import { arr, isObject } from "../json";
import { cut, type Cleaned } from "../config/cleaning";
import type { Panel } from "../config/windowLayout";
import { entryId } from "./entry";
import { cleanCommand, textOf } from "./text";

export const PRESET_KINDS = ["claude", "codex", "terminal"] as const;
export type PresetKind = (typeof PRESET_KINDS)[number];
export const KIND_LABEL: Record<PresetKind, string> = { claude: "Claude Code", codex: "Codex", terminal: "Terminal" };
export const MAX_PRESETS = 100;
export const MAX_ITEMS = 20;

export interface PresetItem {
  folder: string;
  kind: PresetKind;
  /** The window's title. */
  title: string;
}

export interface Preset {
  id: string;
  name: string;
  items: PresetItem[];
  /** The dashboard's panel layout, or null to leave it as it is. */
  layout: Panel[] | null;
}

export interface PresetCheckOptions {
  /** The home folder, for folders written with "~". */
  home: string;
  /** Names a preset that came without a valid id. */
  newId: () => string;
  /** The window settings' layout check (layouts are checked as in Settings); without it, no layout. */
  cleanLayout?: (layout: unknown) => Cleaned<Panel[]>;
}

/** A preset from what the page or the file sent, or why it can't be one. */
export function checkPreset(data: unknown, options: PresetCheckOptions): { value: Preset | null; error: string } {
  if (!isObject(data)) return { value: null, error: "not a preset" };
  const name = cut(cleanCommand(textOf(data.name)), 80);
  if (!name) return { value: null, error: "it needs a name" };
  const items = arr(data.items).slice(0, MAX_ITEMS).map((raw) => toItem(raw, options.home)).filter((i) => i !== null);
  if (!items.length) {
    return { value: null, error: `“${name}” has no windows (each needs an absolute folder and a kind)` };
  }
  let layout: Panel[] | null = null;
  if (Array.isArray(data.layout) && options.cleanLayout) {
    const cleaned = options.cleanLayout(data.layout);
    layout = cleaned.problems.length ? null : cleaned.value;
  }
  return { value: { id: entryId(data) || options.newId(), name, items, layout }, error: "" };
}

function toItem(raw: unknown, home: string): PresetItem | null {
  if (!isObject(raw) || !(PRESET_KINDS as readonly unknown[]).includes(raw.kind) || typeof raw.folder !== "string") return null;
  const folder = expandHome(raw.folder.trim(), home);
  if (!isAbsolute(folder)) return null;
  return { folder: normalizeFolder(folder), kind: raw.kind as PresetKind, title: cut(cleanCommand(textOf(raw.title)), 60) };
}

/** "~" and "~/…" with the home folder spelled out. */
export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? home + path.slice(1) : path;
}

/** The folder without "..", "." and doubled or trailing slashes (as Python's os.path.normpath). */
export function normalizeFolder(path: string): string {
  const out = posix.normalize(path);
  return out.length > 1 ? out.replace(/\/+$/, "") : out;
}
