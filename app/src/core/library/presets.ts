// The project presets file (presets.json): presets in memory, saved after every change.
import { kindName } from "@shared/agents";
import { isObject, parseLine } from "../json";
import type { Cleaned } from "../config/cleaning";
import { errorReason, readText, writeFileAtomic } from "../config/files";
import type { Panel } from "../config/windowLayout";
import { checkPreset, MAX_PRESETS, type Preset, type PresetKind } from "./preset";

export interface PresetView {
  id: string;
  name: string;
  layout: boolean;
  items: { folder: string; kind: PresetKind; kindLabel: string; title: string }[];
}

export interface PresetsOptions {
  home: string;
  cleanLayout?: (layout: unknown) => Cleaned<Panel[]>;
}

/** Presets saved to `path` after every change (null: never saved, for the demo and tests). */
export class Presets {
  presets: Preset[] = [];
  problems: string[] = [];
  private lastId = 0;

  constructor(readonly path: string | null, private readonly options: PresetsOptions) {
    const raw = this.readFile();
    const items = isObject(raw) && Array.isArray(raw.presets) ? raw.presets : null;
    if (!items && truthy(raw)) this.problems.push("presets: no preset list in the file — starting empty");
    for (const item of (items ?? []).slice(0, MAX_PRESETS)) {
      const checked = this.check(item);
      if (checked.value) this.presets.push(checked.value);
      else this.problems.push(`presets: skipped one — ${checked.error}`);
    }
  }

  private readFile(): unknown {
    if (!this.path) return undefined;
    const text = readText(this.path);
    if (text === null) return undefined;
    const raw = text instanceof Error ? undefined : parseLine(text);
    if (raw === undefined) {
      this.problems.push(`presets: couldn't read the file (${text instanceof Error ? "it can't be read" : "it isn't valid JSON"})`);
    }
    return raw;
  }

  /** A preset from what the page sent, with this file's id counter and layout check. */
  check(data: unknown): { value: Preset | null; error: string } {
    return checkPreset(data, { home: this.options.home, cleanLayout: this.options.cleanLayout, newId: () => this.newId() });
  }

  save(): string {
    if (!this.path) return "";
    try {
      writeFileAtomic(this.path, JSON.stringify({ version: 1, presets: this.presets }, null, 2));
    } catch (e) {
      return `Couldn't save the presets: ${errorReason(e)}`;
    }
    return "";
  }

  find(id: string): Preset | undefined {
    return this.presets.find((p) => p.id === id);
  }

  /** Adds a preset, or replaces the one with the same id; returns an error message or "". */
  put(preset: Preset): string {
    const old = this.find(preset.id);
    if (old) {
      this.presets[this.presets.indexOf(old)] = preset;
    } else if (this.presets.length >= MAX_PRESETS) {
      return `At most ${MAX_PRESETS} presets.`;
    } else {
      while (this.find(preset.id)) preset.id = this.newId();
      this.presets.push(preset);
    }
    return this.save();
  }

  delete(id: string): string {
    const preset = this.find(id);
    if (!preset) return "No such preset.";
    this.presets.splice(this.presets.indexOf(preset), 1);
    return this.save();
  }

  view(): PresetView[] {
    return this.presets.map((p) => ({
      id: p.id, name: p.name, layout: p.layout !== null,
      items: p.items.map((i) => ({ folder: i.folder, kind: i.kind, kindLabel: kindName(i.kind), title: i.title })),
    }));
  }

  /** A fresh id ("p1", "p2", …) that no preset here has. */
  newId(): string {
    do this.lastId += 1; while (this.find(`p${this.lastId}`));
    return `p${this.lastId}`;
  }
}

/** Whether Python would count the file's content as something (an empty object or list is nothing). */
function truthy(raw: unknown): boolean {
  if (Array.isArray(raw)) return raw.length > 0;
  if (isObject(raw)) return Object.keys(raw).length > 0;
  return Boolean(raw);
}
