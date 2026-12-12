// The library (library.json): saved prompts, commands and chain templates, with {{parameters}}. Using a
// prompt or command only fills the message field; launching a chain only makes fresh, unapproved cards.
import { isObject, parseLine } from "../json";
import { errorReason, readText, writeFileAtomic } from "../config/files";
import { checkEntry, entryId, entryParams, MAX_ENTRIES, type ChainStep, type Entry } from "./entry";
import { render } from "./params";
import { starterEntries } from "./starters";

export interface EntryView extends Entry {
  params: { name: string; default: string | null }[];
}

/** The entry saved (it stays in the list even when writing the file failed), and an error or "". */
export interface PutResult {
  entry: Entry | null;
  error: string;
}

export interface FilledChain {
  steps: ChainStep[] | null;
  missing: string[];
  error: string;
}

/** Entries in memory, saved to `path` after every change (null: never saved, for the demo and tests). */
export class Library {
  entries: Entry[] = [];
  problems: string[] = [];
  private lastId = 0;

  constructor(readonly path: string | null) {
    this.load();
  }

  load(): void {
    this.entries = [];
    this.problems = [];
    const raw = this.readFile() ?? { entries: starterEntries() };
    const items = isObject(raw) && Array.isArray(raw.entries) ? raw.entries : null;
    if (!items) this.problems.push("library: no entry list in the file — starting empty");
    const ids = new Set<string>();
    for (const item of (items ?? []).slice(0, MAX_ENTRIES)) {
      const checked = checkEntry(item, () => this.newId());
      if (!checked.value) {
        this.problems.push(`library: skipped an entry — ${checked.error}`);
        continue;
      }
      const entry = checked.value;
      if (ids.has(entry.id)) entry.id = this.newId();
      ids.add(entry.id);
      this.entries.push(entry);
    }
  }

  /** The file's content; undefined when there is no file, or it can't be read (then the examples load). */
  private readFile(): unknown {
    if (!this.path) return undefined;
    const text = readText(this.path);
    if (text === null) return undefined;
    const raw = text instanceof Error ? undefined : parseLine(text);
    if (raw === undefined) {
      const why = text instanceof Error ? "it can't be read" : "it isn't valid JSON";
      this.problems.push(`library: couldn't read the file (${why}) — starting with the examples`);
    }
    return raw;
  }

  /** Writes the file in one step; returns an error message or "". */
  save(): string {
    if (!this.path) return "";
    try {
      writeFileAtomic(this.path, JSON.stringify({ version: 1, entries: this.entries }, null, 2));
    } catch (e) {
      return `Couldn't save the library: ${errorReason(e)}`;
    }
    return "";
  }

  find(id: string): Entry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  /** Adds an entry, or replaces the one with the same id. */
  put(data: unknown): PutResult {
    const checked = checkEntry(data, () => this.newId());
    if (!checked.value) return { entry: null, error: checked.error };
    const entry = checked.value;
    const givenId = isObject(data) ? entryId(data) : "";
    const old = givenId ? this.find(givenId) : undefined;
    if (old) {
      this.entries[this.entries.indexOf(old)] = entry;
    } else if (this.entries.length >= MAX_ENTRIES) {
      return { entry: null, error: `The library holds at most ${MAX_ENTRIES} entries.` };
    } else {
      do entry.id = this.newId(); while (this.find(entry.id));
      this.entries.push(entry);
    }
    return { entry, error: this.save() };
  }

  delete(id: string): string {
    const entry = this.find(id);
    if (!entry) return "No such entry.";
    this.entries.splice(this.entries.indexOf(entry), 1);
    return this.save();
  }

  view(): EntryView[] {
    return this.entries.map((e) => ({ ...e, params: entryParams(e) }));
  }

  /** A chain template's steps with its parameters filled in. */
  chainSteps(id: string, values: unknown): FilledChain {
    const entry = this.find(id);
    if (!entry || entry.kind !== "chain") return { steps: null, missing: [], error: "No such chain." };
    const missing: string[] = [];
    const steps = entry.steps.map((s) => {
      const filled = render(s.text, values);
      for (const name of filled.missing) if (!missing.includes(name)) missing.push(name);
      return { ...s, text: filled.text };
    });
    return { steps, missing, error: "" };
  }

  private newId(): string {
    this.lastId += 1;
    return `e${this.lastId}`;
  }
}
