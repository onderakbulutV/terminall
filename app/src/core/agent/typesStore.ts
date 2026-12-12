// Your agent types, kept on disk (~/.config/terminall/agent-types.json) after the built-in ones (types.ts).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { arr, isObject, type Json } from "../json";
import { systemMessage } from "./runs/errors";
import { AgentType, BUILTIN, check, MAX_TYPES, toJson } from "./types";

/** The name Python gives a reading error, as the problem it reports says it. */
function errorName(error: unknown): string {
  if (error instanceof SyntaxError) return "JSONDecodeError";
  if (error instanceof TypeError && (error as { code?: unknown }).code === "ERR_ENCODING_INVALID_ENCODED_DATA") {
    return "UnicodeDecodeError";
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "EACCES" || code === "EPERM") return "PermissionError";
  if (code === "EISDIR") return "IsADirectoryError";
  return "OSError";
}

/** The built-in types, then yours; yours are saved to `path` after every change (null: never — the demo and
 *  tests). */
export class AgentTypes {
  own: AgentType[] = [];
  problems: string[] = [];
  private nextId = 1;

  constructor(readonly path: string | null) {
    this.load();
  }

  load(): void {
    this.own = [];
    this.problems = [];
    if (!this.path || !existsSync(this.path)) return;
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(this.path)));
    } catch (e) {
      this.problems.push(`Your agent types couldn't be read (${errorName(e)}); the built-in ones are there.`);
      return;
    }
    for (const item of arr(isObject(raw) ? raw.types : null).slice(0, MAX_TYPES)) {
      const { type, problem } = check(item);
      if (!type || !isObject(item)) {
        this.problems.push(`An agent type was left out: ${problem}`);
        continue;
      }
      type.id = typeof item.id === "string" && item.id ? item.id : this.newId();
      if (this.find(type.id)) type.id = this.newId();
      this.own.push(type);
    }
  }

  /** Writes your types (to a new file first, so a crash never leaves half a file). "" or what went wrong. */
  save(): string {
    if (!this.path) return "";
    const dir = dirname(this.path);
    const tmp = join(dir, `.agent-types-${randomBytes(6).toString("hex")}.json`);
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(tmp, JSON.stringify({ version: 1, types: this.own.map(toJson) }, null, 2), { encoding: "utf8", flag: "wx" });
      renameSync(tmp, this.path);
    } catch (e) {
      rmSync(tmp, { force: true });
      return `Couldn't save your agent types: ${systemMessage(e)}`;
    }
    return "";
  }

  private newId(): string {
    for (;;) {
      const id = `type-${this.nextId++}`;
      if (!this.find(id)) return id;
    }
  }

  all(): AgentType[] {
    return [...BUILTIN, ...this.own];
  }

  find(typeId: string): AgentType | null {
    return this.all().find((t) => t.id === typeId) ?? null;
  }

  /** Adds a type, or replaces one of yours with the same id. A built-in one is never changed. With the type
   *  kept, `problem` is "" or why it couldn't be saved (it is kept in memory all the same). */
  put(data: unknown): { type: AgentType | null; problem: string } {
    const checked = check(data);
    const t = checked.type;
    if (!t) return checked;
    const old = t.id ? this.find(t.id) : null;
    if (old?.builtin) return { type: null, problem: "A built-in agent type can't be changed — duplicate it, then change the copy." };
    if (old) {
      this.own[this.own.indexOf(old)] = t;
    } else if (this.own.length >= MAX_TYPES) {
      return { type: null, problem: `You can keep at most ${MAX_TYPES} agent types.` };
    } else {
      t.id = this.newId();
      this.own.push(t);
    }
    return { type: t, problem: this.save() };
  }

  delete(typeId: string): string {
    const t = this.find(typeId);
    if (!t) return "No such agent type.";
    if (t.builtin) return "A built-in agent type can't be deleted.";
    this.own.splice(this.own.indexOf(t), 1);
    return this.save();
  }

  /** Every type as the page shows it: its saved form, and how many sessions of each kind it may use. */
  view(): Json[] {
    return this.all().map((t) => ({ ...toJson(t), sessions: t.sessions() }));
  }
}
