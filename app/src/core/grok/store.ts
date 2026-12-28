// Grok's own records of its sessions, only read: which session each window has open (active_sessions.json), and for each
// session its title and folder (meta.json), its turns' usage (usage.json) and its messages (session.sqlite). Grok doesn't
// describe these files, so anything that isn't as expected is left out, and its window still shows.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { arr, isObject, num, obj, parseLine, str, type Json } from "../json";

/** Grok's folder: GROK_HOME, else ~/.grok. */
export const grokHome = (env: Record<string, string | undefined>, home: string): string => env.GROK_HOME || join(home, ".grok");

export interface GrokMeta {
  id: string;
  title: string;
  cwd: string;
  created: number;
  updated: number;
}

export interface GrokTurn {
  id: string;
  ended: number;
  output: number;
  total: number;
  model: string;
}

export interface GrokMessage {
  row: number;
  key: string;
  role: string;
  content: unknown;
}

/** What the reader needs of Grok's folder (the tests make one up). */
export interface GrokStore {
  /** Each open window's process and its session. */
  open(): Map<number, string>;
  /** The sessions written to since `since`. */
  recent(since: number): GrokMeta[];
  meta(id: string): GrokMeta | null;
  model(id: string): string;
  turns(id: string): GrokTurn[];
  /** Changes whenever the session's messages or turns may have ("" when it has none). */
  stamp(id: string): string;
  /** The messages after row `after`, oldest first. */
  messages(id: string, after: number): GrokMessage[];
}

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;
const MESSAGE_KEY = "agentKv:blob:";
const JSON_START = 0x7b;                    // "{": the other rows are Grok's own binary state
const seconds = (iso: unknown): number => { const t = Date.parse(str(iso)); return Number.isFinite(t) ? t / 1000 : 0; };

export class GrokFiles implements GrokStore {
  /** The table each session's messages are in: found by its columns, as its name says nothing. */
  private readonly tables = new Map<string, string>();

  constructor(private readonly root: string) {}

  private folder(id: string, ...file: string[]): string {
    return join(this.root, "agent-host", "sessions", id, ...file);
  }

  private json(path: string): unknown {
    try { return parseLine(readFileSync(path, "utf8").trim()); } catch { return undefined; }
  }

  open(): Map<number, string> {
    const found = arr(this.json(join(this.root, "active_sessions.json"))).map(obj);
    return new Map(found.filter((x) => num(x.pid) > 0 && SESSION_ID.test(str(x.session_id))).map((x) => [num(x.pid), str(x.session_id)]));
  }

  recent(since: number): GrokMeta[] {
    let ids: string[];
    try { ids = readdirSync(join(this.root, "agent-host", "sessions")); } catch { return []; }
    return ids.map((id) => this.meta(id)).filter((m): m is GrokMeta => m !== null && m.updated >= since);
  }

  meta(id: string): GrokMeta | null {
    if (!SESSION_ID.test(id)) return null;
    const m = this.json(this.folder(id, "meta.json"));
    if (!isObject(m) || m.isArchived === true) return null;
    return { id, title: str(m.title), cwd: str(arr(m.workspacePaths)[0]), created: num(m.createdAtMs) / 1000, updated: num(m.updatedAtMs) / 1000 };
  }

  model(id: string): string {
    try { return readFileSync(this.folder(id, "grok-session-model"), "utf8").trim().slice(0, 80); } catch { return ""; }
  }

  turns(id: string): GrokTurn[] {
    const all = arr(obj(this.json(this.folder(id, "usage.json"))).turns).map(obj).map((t: Json) => ({ id: str(t.turnId).replace(/^usage:/, "") || String(num(t.turnNumber)),
      ended: seconds(t.endedAt), output: num(t.outputTokens), total: num(t.totalTokens), model: str(t.primaryModelId) })).filter((t) => t.ended > 0);
    // a turn you stop is written twice: that it ended, then what it used
    const turns = new Map<string, GrokTurn>();
    for (const t of all) if (t.total >= (turns.get(t.id)?.total ?? 0)) turns.set(t.id, t);
    return [...turns.values()];
  }

  stamp(id: string): string {
    return ["session.sqlite", "session.sqlite-wal", "usage.json"].map((file) => {
      try { const s = statSync(this.folder(id, file)); return `${s.size}@${s.mtimeMs}`; } catch { return ""; }
    }).join("|").replace(/^\|+$/, "");
  }

  messages(id: string, after: number): GrokMessage[] {
    let db: DatabaseSync | null = null;
    try {
      db = openUntouched(this.folder(id, "session.sqlite"));
      const table = this.tables.get(id) ?? messageTable(db);
      if (!table) return [];
      this.tables.set(id, table);
      const rows = db.prepare(`select rowid as row, key, value from "${table}" where rowid > ? and key >= ? and key < ? order by rowid`)
        .all(after, MESSAGE_KEY, `${MESSAGE_KEY}~`);
      return rows.flatMap((r): GrokMessage[] => {
        const value = r.value instanceof Uint8Array ? Buffer.from(r.value) : Buffer.from(str(r.value));
        const m = value[0] === JSON_START ? parseLine(value.toString("utf8")) : undefined;
        return isObject(m) && str(m.role) ? [{ row: num(r.row), key: str(r.key), role: str(m.role), content: m.content }] : [];
      });
    } catch {                                  // being written, or not as expected: read again when it changes
      return [];
    } finally {
      db?.close();
    }
  }
}

/** Opens a database without adding a file to Grok's folder: SQLite makes its two side files even to read when they are
 *  missing. Without them nothing writes to it, so it is read as a file that doesn't change. */
function openUntouched(path: string): DatabaseSync {
  if (existsSync(`${path}-wal`) && existsSync(`${path}-shm`)) return new DatabaseSync(path, { readOnly: true });
  const url = pathToFileURL(path);
  url.searchParams.set("immutable", "1");
  return new DatabaseSync(url, { readOnly: true });
}

/** The table with the messages: the one of the key and value tables that has any ("" when there is none yet). */
function messageTable(db: DatabaseSync): string {
  const tables = db.prepare("select name from sqlite_master where type = 'table'").all().map((t) => str(t.name)).filter((t) => /^\w+$/.test(t));
  return tables.find((t) => {
    const columns = db.prepare(`pragma table_info("${t}")`).all().map((c) => str(c.name));
    return columns.includes("key") && columns.includes("value")
      && db.prepare(`select 1 from "${t}" where key >= ? and key < ? limit 1`).get(MESSAGE_KEY, `${MESSAGE_KEY}~`) !== undefined;
  }) ?? "";
}
