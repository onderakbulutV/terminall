// What a program in a terminal says of itself through the program status protocol (OSC 7501): idle, working, waiting
// for you, done or failed. A program may ask first whether the terminal knows the protocol. Everything in a report comes
// from the program, so it is checked whole before any of it is kept, and nothing of it is ever written back.
const STATES = ["idle", "working", "done", "blocked", "error"] as const;
const KINDS = ["permission", "question", "auth"] as const;
export type ProgramState = (typeof STATES)[number];

export interface ProgramStatus {
  state: ProgramState;
  /** What a blocked program needs of you ("" when it doesn't say). */
  kind: (typeof KINDS)[number] | "";
  /** The program's own name for itself ("grok"), "" when it gives none. */
  app: string;
  /** One line: what it does, waits for or finished. */
  message: string;
}

export const PROGRAM_STATUS = 7501;
export const STATUS_REPLY = `\x1b]${PROGRAM_STATUS};?:states=${STATES.join(",")}:kinds=${KINDS.join(",")}\x1b\\`;

const REPORT_CHARS = 4096, MESSAGE_CHARS = 2732, TITLE_CHARS = 256, RECORDS = 64;
const VALUE = /^[A-Za-z0-9_.,+/=-]*$/;
const APP = /^[A-Za-z0-9_.+-]{1,32}$/;
const ID = /^[A-Za-z0-9_.+-]{1,32}(?:\/[A-Za-z0-9_.+-]{1,32}){0,7}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** A free-text value as text; null when the report must be dropped for it. */
function textOf(value: string, longest: number): string | null {
  if (value.length > longest || !BASE64.test(value) || value.replace(/=+$/, "").length % 4 === 1) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(value, "base64"));
    return CONTROL.test(text) ? null : text.replace(INVISIBLE, "");
  } catch {
    return null;
  }
}

/** One terminal's reports, by the id each was given ("" for the program itself). */
export class ProgramRecords {
  private readonly records = new Map<string, ProgramStatus>();

  /** Takes a report's text; true when it is the question whether the terminal knows the protocol. */
  take(body: string): boolean {
    if (body.trim() === "?") return true;
    if (body.length > REPORT_CHARS) return false;
    const keys = new Map<string, string>();
    for (const pair of body.split(":")) {
      const at = pair.indexOf("="), key = pair.slice(0, at).trim(), value = pair.slice(at + 1).trim();
      if (at > 0 && /^[a-z]{1,16}$/.test(key) && VALUE.test(value)) keys.set(key, value);
    }
    const id = keys.get("id") ?? "", state = keys.get("state") ?? "", app = keys.get("app") ?? "";
    if (id && !ID.test(id)) return false;
    if (state === "clear") { this.clear(id); return false; }
    if (!STATES.includes(state as ProgramState)) return false;
    const message = textOf(keys.get("msg") ?? "", MESSAGE_CHARS);
    if (message === null || textOf(keys.get("title") ?? "", TITLE_CHARS) === null) return false;
    const kind = KINDS.find((k) => state === "blocked" && k === keys.get("kind")) ?? "";
    this.records.delete(id);                                    // kept in the order they were last told
    this.records.set(id, { state: state as ProgramState, kind, app: APP.test(app) ? app : "", message });
    if (this.records.size > RECORDS) this.records.delete(this.records.keys().next().value!);
    return false;
  }

  /** A new shell prompt: what ran is over. */
  prompt(): void {
    for (const [id, r] of this.records) if (r.state !== "done" && r.state !== "error") this.records.delete(id);
  }

  /** Forgets a report and the ones under it (all of them without an id). */
  clear(id = ""): void {
    for (const key of [...this.records.keys()]) if (!id || key === id || key.startsWith(`${id}/`)) this.records.delete(key);
  }

  /** The program now: what waits for you in it first, else what it says of itself. */
  now(): ProgramStatus | null {
    const root = this.records.get("") ?? null;
    const waiting = root?.state === "blocked" ? root : [...this.records.values()].find((r) => r.state === "blocked");
    return waiting ? { ...waiting, app: waiting.app || (root?.app ?? "") } : root;
  }
}
