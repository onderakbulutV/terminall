// Session tags (session-tags.json): a list of tag names (release, developer…) and the sessions each one is
// on. A tag has an id that never changes and a name that can, so a rename shows on every session at once.
// Sessions are named by their tag owner ("claude:<sid>", "codex:<thread>", "shell:<tty>:<pid>:<start>"…).
// Owners that can't be recognised after a restart are kept in memory only.
//
// Every change is checked, written to the file in one step and only then applied, so a failed write
// leaves the tags as they were and says why. Without a path (tests, the demo) nothing is written.
import { randomUUID } from "node:crypto";
import { renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isObject, parseLine, type Json } from "../json";
import { errorReason, readText, toJsonText, writeFileAtomic } from "../config/files";
import { cleanTagName, type Tag } from "./tagName";

export const TAGS_FILE_NAME = "session-tags.json";
export const VERSION = 1;
export const MAX_TAGS = 100;
export const MAX_OWNER = 200;
const ID = /^t[0-9a-f]{8}$/;

type Assignments = Map<string, string[]>;

export interface TagCount extends Tag {
  count: number;
}

export interface TagsDeps {
  /** Writes the file in one step (tests fake a full disk). */
  write?: (path: string, text: string) => void;
  /** A new tag id not in `taken`. */
  newId?: (taken: Set<string>) => string;
  now?: () => Date;
}

export class Tags {
  readonly problems: string[] = [];
  private path: string | null;
  private tags: Tag[] = [];
  private saved: Assignments = new Map();      // owner -> tag ids, written to the file
  private memory: Assignments = new Map();     // owner -> tag ids, kept until the window closes
  private readonly write: (path: string, text: string) => void;
  private readonly newId: (taken: Set<string>) => string;
  private readonly now: () => Date;

  constructor(path: string | null, deps: TagsDeps = {}) {
    this.path = path;
    this.write = deps.write ?? writeFileAtomic;
    this.newId = deps.newId ?? randomTagId;
    this.now = deps.now ?? (() => new Date());
    this.load();
  }

  // ---------------------------------------------------------------- reading
  private load(): void {
    if (!this.path) return;
    const text = readText(this.path);
    if (text === null) return;                       // no file yet: no tags, and nothing else changes
    if (text instanceof Error) {
      // it may be fine but unreadable right now: never overwrite what couldn't be read
      this.problems.push(`Couldn't read the session tags (${errorReason(text)}). Tags can't be saved until terminALL restarts.`);
      this.path = null;
      return;
    }
    const raw = parseLine(text);
    if (isObject(raw) && typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version > VERSION) {
      this.problems.push("The session tags were saved by a newer terminALL. They aren't shown, and changes to tags "
        + "won't be saved, so that file stays as it is.");
      this.path = null;
      return;
    }
    if (!isObject(raw) || !Array.isArray(raw.tags)) {
      this.keepUnreadable(this.path);
      return;
    }
    this.readTags(raw.tags);
    this.readSessions(raw.sessions);
  }

  private readTags(items: unknown[]): void {
    const names = new Set<string>();
    for (const item of items.slice(0, MAX_TAGS)) {
      const { name, error } = cleanTagName(isObject(item) ? item.name : null);
      const id = isObject(item) ? item.id : null;
      if (error || typeof id !== "string" || !ID.test(id) || this.find(id) || names.has(fold(name))) {
        this.problems.push("Skipped a session tag that couldn't be read.");
        continue;
      }
      names.add(fold(name));
      this.tags.push({ id, name });
    }
  }

  private readSessions(sessions: unknown): void {
    if (!isObject(sessions)) return;
    for (const [owner, ids] of Object.entries(sessions as Json)) {
      if (!validOwner(owner) || !Array.isArray(ids)) continue;
      const kept = this.known(ids.filter((i): i is string => typeof i === "string"));
      if (kept.length) this.saved.set(owner, kept);
    }
  }

  /** The file isn't session tags as terminALL writes them: move it aside, so the next save can't overwrite
   *  what someone may still want, and start empty. */
  private keepUnreadable(path: string): void {
    const aside = join(dirname(path), `session-tags.unreadable-${stamp(this.now())}.json`);
    try {
      renameSync(path, aside);
    } catch (e) {
      this.problems.push(`Couldn't read the session tags, or move them aside (${errorReason(e)}). Tags can't be saved `
        + "until terminALL restarts.");
      this.path = null;
      return;
    }
    this.problems.push(`Couldn't read the session tags. The file was kept as ${basename(aside)} and tags start empty.`);
  }

  /** The ids that name a tag, once each, in the tag list's order. */
  private known(ids: string[]): string[] {
    return this.tags.map((t) => t.id).filter((id) => ids.includes(id));
  }

  /** Every tag, with how many sessions it is on. */
  catalog(): TagCount[] {
    const counts = new Map(this.tags.map((t) => [t.id, 0]));
    for (const ids of [...this.saved.values(), ...this.memory.values()]) {
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return this.tags.map((t) => ({ id: t.id, name: t.name, count: counts.get(t.id) ?? 0 }));
  }

  /** The ids of the tags on one owner, in the tag list's order. */
  of(owner: string): string[] {
    return [...(this.memory.get(owner) ?? this.saved.get(owner) ?? [])];
  }

  /** owner -> the names of its tags, for drawing the dashboard. */
  labels(): Record<string, string[]> {
    const names = new Map(this.tags.map((t) => [t.id, t.name]));
    return Object.fromEntries([...this.merged()].map(([owner, ids]) => [owner, ids.map((id) => names.get(id) ?? "")]));
  }

  /** owner -> [[tag id, name], …] of its tags (the id gives a tag its colour). */
  chips(): Record<string, [string, string][]> {
    const names = new Map(this.tags.map((t) => [t.id, t.name]));
    return Object.fromEntries([...this.merged()].map(([owner, ids]) =>
      [owner, ids.map((id): [string, string] => [id, names.get(id) ?? ""])]));
  }

  owners(): string[] {
    return [...this.merged().keys()];
  }

  /** The saved owners, then the memory-only ones (a memory entry wins for an owner in both). */
  private merged(): Assignments {
    const all = new Map([...this.saved, ...this.memory]);
    for (const [owner, ids] of all) if (!ids.length) all.delete(owner);
    return all;
  }

  // ---------------------------------------------------------------- changing
  create(value: unknown): { tag: Tag | null; error: string } {
    const { name, error } = cleanTagName(value);
    if (error) return { tag: null, error };
    const same = this.named(name);
    if (same) return { tag: null, error: `There is already a tag called “${same.name}”.` };
    if (this.tags.length >= MAX_TAGS) return { tag: null, error: `At most ${MAX_TAGS} tags.` };
    const tag = { id: this.newId(new Set(this.tags.map((t) => t.id))), name };
    const why = this.commit([...this.tags, tag], this.saved);
    return why ? { tag: null, error: why } : { tag, error: "" };
  }

  rename(id: unknown, value: unknown): string {
    const { name, error } = cleanTagName(value);
    if (error) return error;
    const old = this.find(id);
    if (!old) return "That tag no longer exists.";
    const other = this.named(name);
    if (other && other.id !== old.id) return `There is already a tag called “${other.name}”.`;
    if (old.name === name) return "";
    return this.commit(this.tags.map((t) => (t.id === old.id ? { id: t.id, name } : t)), this.saved);
  }

  /** Removes the tag and takes it off every session it is on, shown or not. Returns that number. */
  delete(id: unknown): { removed: number; error: string } {
    const tag = this.find(id);
    if (!tag) return { removed: 0, error: "That tag no longer exists." };
    const removed = [...this.saved.values(), ...this.memory.values()].filter((ids) => ids.includes(tag.id)).length;
    const why = this.commit(this.tags.filter((t) => t.id !== tag.id), without(this.saved, tag.id));
    if (why) return { removed: 0, error: why };
    this.memory = without(this.memory, tag.id);
    return { removed, error: "" };
  }

  /** Sets the whole list of tags on one owner (the tag picker saves its checklist in one go). Asking for
   *  what is already there changes nothing, so a retried save is harmless. */
  assign(owner: unknown, tagIds: unknown, durable: boolean): string {
    if (typeof owner !== "string" || !validOwner(owner)) return "This row can't have tags.";
    const ids = Array.isArray(tagIds) ? tagIds : [];
    if (ids.some((i) => typeof i !== "string" || !this.find(i))) {
      return "A tag in the list was deleted meanwhile — check the list and save again.";
    }
    const kept = this.known(ids as string[]);
    const target = durable ? new Map(this.saved) : new Map(this.memory);
    target.delete(owner);
    if (kept.length) target.set(owner, kept);
    if (!durable) {
      this.memory = target;
      return "";
    }
    return sameAssignments(target, this.saved) ? "" : this.commit(this.tags, target);
  }

  /** A Codex window's thread became known for sure: the window's tags move to the thread (added to the
   *  thread's own), and the window's own entry goes. */
  adopt(old: string, owner: string): string {
    const moved = [...(this.memory.get(old) ?? []), ...(this.saved.get(old) ?? [])];
    if (!moved.length || old === owner) return "";
    const ids = this.known([...(this.saved.get(owner) ?? []), ...moved]);
    const saved = new Map([...this.saved].filter(([k]) => k !== old && k !== owner));
    saved.set(owner, ids);
    const why = this.commit(this.tags, saved);
    if (!why) this.memory.delete(old);
    return why;
  }

  /** Drops the tags of owners that are gone for good (a shell or a Codex window that has exited). */
  forget(owners: Iterable<string>): string {
    const gone = new Set(owners);
    this.memory = new Map([...this.memory].filter(([k]) => !gone.has(k)));
    const saved = new Map([...this.saved].filter(([k]) => !gone.has(k)));
    return sameAssignments(saved, this.saved) ? "" : this.commit(this.tags, saved);
  }

  // ---------------------------------------------------------------- internals
  private find(id: unknown): Tag | undefined {
    return typeof id === "string" ? this.tags.find((t) => t.id === id) : undefined;
  }

  private named(name: string): Tag | undefined {
    return this.tags.find((t) => fold(t.name) === fold(name));
  }

  /** Writes the new state, then uses it. A failed write keeps the old state and says why. */
  private commit(tags: Tag[], saved: Assignments): string {
    if (this.path) {
      const data = { version: VERSION, tags: tags.map((t) => ({ id: t.id, name: t.name })), sessions: Object.fromEntries(saved) };
      try {
        this.write(this.path, toJsonText(data));
      } catch (e) {
        return `Couldn't save the tags: ${errorReason(e)}. Nothing was changed.`;
      }
    }
    this.tags = [...tags];
    this.saved = new Map(saved);
    return "";
  }
}

const validOwner = (owner: string): boolean => owner.length > 0 && [...owner].length <= MAX_OWNER;

/** Case-insensitive comparison, close to Python's str.casefold(): "ß" and "SS" match, Turkish "ı" and "i" don't. */
const fold = (text: string): string => text.toLowerCase().replace(/ß/g, "ss");

function without(assignments: Assignments, id: string): Assignments {
  const out: Assignments = new Map();
  for (const [owner, ids] of assignments) {
    const kept = ids.filter((i) => i !== id);
    if (kept.length) out.set(owner, kept);
  }
  return out;
}

function sameAssignments(a: Assignments, b: Assignments): boolean {
  if (a.size !== b.size) return false;
  for (const [owner, ids] of a) {
    const other = b.get(owner);
    if (!other || other.length !== ids.length || other.some((id, i) => id !== ids[i])) return false;
  }
  return true;
}

function randomTagId(taken: Set<string>): string {
  for (;;) {
    const id = "t" + randomUUID().replace(/-/g, "").slice(0, 8);
    if (!taken.has(id)) return id;
  }
}

/** 20261213-142530, local time. */
function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
