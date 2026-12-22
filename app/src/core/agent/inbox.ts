// The agents' task cards (their steps), kept on disk so a restart doesn't lose them. No UI code.
//
// One versioned JSON file next to the window's settings (agent-inbox.json). It is written whole and
// atomically (a temporary file, fsync, rename) after every change, and before anything is typed into a
// terminal, so the file always says what may have reached a session.
//
// Loading is careful, never generous: drafts come back for review, with their approvals taken back; a card
// that was being sent when terminALL stopped comes back as "delivery uncertain" (its session's record decides,
// through the usual reconciliation); a chain approved to run automatically comes back approved step by step
// only. Nothing is ever sent because terminALL restarted. A file that can't be read is set aside (renamed
// .broken) and said so; the demo keeps nothing (no path).
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { basename, dirname } from "node:path";
import { arr, isObject, type Json } from "../json";
import { cardFromJson, cardToJson, requestsFromJson } from "./cardJson";
import {
  CHAIN_AUTO, CHAIN_STEPS, check, DELIVERED, FAILED, IN_FLIGHT, isBackground, NEEDS_INPUT, UNCERTAIN, WAITING,
  type Card, type CardIds,
} from "./drafts";

export const VERSION = 1;
export const KEEP = 60;          // cards kept (the newest); delivered ones go first

/** How the inbox reads and writes the agents (missions) it keeps beside the cards. */
export interface MissionCodec<M> {
  keep: number;                            // agents kept (the newest)
  fromJson(d: unknown): M | null;
  toJson(m: M): Json;
  restored(m: M): M;                       // what a saved agent becomes after a restart
  bumpIds(missions: M[]): void;            // new agents get ids after the restored ones
  cardsOf(m: M): string[];                 // the ids of the cards it still needs ("" for none)
}

export interface InboxOptions<M> {
  path: string | null;                     // null: nothing is kept (the demo)
  ids: CardIds;                            // new cards get ids after the restored ones
  clock: () => number;
  /** How agents are kept. Without it none are read, and a save writes an empty list (the saved agents are lost):
   *  the app always passes one. */
  missions?: MissionCodec<M>;
}

export interface Loaded<M> {
  cards: Card[];
  requests: Json[];
  missions: M[];
}

/** What a saved card becomes after a restart: never approved, never on its way. */
export function restored(c: Card, now: number): Card {
  c.runApprovals = [];
  if (Object.keys(c.runStart).length && !Object.keys(c.runChanges).length) {
    // its run was going when terminALL stopped: how the worktree ended was never looked at
    c.runChanges = { state: "incomplete", reason: "terminALL stopped before this run's end was recorded, so what it "
      + "changed in the worktree is unknown." };
  }
  if (IN_FLIGHT.includes(c.state) && isBackground(c.target)) {
    // its run ended with terminALL (a run never outlives it): what it did is in the project
    c.sendingText = "";
    c.setState(FAILED, "terminALL stopped while this ran in the background, which stopped the run too. Check the "
      + "project, then retry it or remove the card.", now);
  } else if (IN_FLIGHT.includes(c.state)) {
    const text = c.sentText || c.sendingText;
    c.sentText = text;
    c.sendingText = "";
    if (text) {
      c.setState(UNCERTAIN, "terminALL stopped while sending this card. Its session's record decides whether it "
        + "arrived; check the session before trying again.", now);
    } else {
      c.state = NEEDS_INPUT;
      c.note = "";
    }
  }
  c.sendingText = "";
  if (c.chainMode === CHAIN_AUTO) c.chainMode = CHAIN_STEPS;   // an automatic chain doesn't go on by itself
  if (!IN_FLIGHT.includes(c.state) && c.state !== DELIVERED) {
    c.approved = "";
    if (c.state !== UNCERTAIN) {
      c.state = NEEDS_INPUT;
      check(c, now);
    }
  }
  return c;
}

/** Why the file's contents can't be used, or "" when they can. */
function unusable(data: unknown): string {
  if (data === undefined) return "it isn't valid JSON";
  if (!isObject(data) || data.version !== VERSION || !Array.isArray(data.cards)) return "it isn't a version 1 inbox";
  return "";
}

/** The plain words of a file system error ("permission denied"). */
function osReason(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return /^[A-Z]+: ([^,]+)/.exec(message)?.[1] ?? message;
}

function writeDurably(path: string, text: string): void {
  const folder = dirname(path) || ".";
  mkdirSync(folder, { recursive: true });
  const tmp = path + ".tmp";
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  const dir = openSync(folder, "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

export class Inbox<M = never> {
  readonly path: string | null;
  problems: string[] = [];
  missions: M[] = [];              // the agents load() found, restored

  constructor(private readonly options: InboxOptions<M>) {
    this.path = options.path;
  }

  /** The saved cards (restored for a fresh start), requests and agents. Never throws. readOnly: a file that
   *  can't be read is left where it is (for the report). */
  load(now: number, readOnly = false): Loaded<M> {
    const empty: Loaded<M> = { cards: [], requests: [], missions: [] };
    if (!this.path || !existsSync(this.path)) return empty;
    const data = this.read(this.path, readOnly);
    if (!data) return empty;
    const saved = arr(data.cards);
    let cards = saved.map(cardFromJson).filter((c): c is Card => c !== null);
    if (saved.length > cards.length) this.problems.push(`${saved.length - cards.length} saved task card(s) couldn't be read and were left out.`);
    cards = cards.map((c) => restored(c, now));
    const ids = new Set(cards.map((c) => c.id));
    for (const c of cards) {                 // a step whose earlier step is gone can never get its answer
      if (c.after && !ids.has(c.after) && !c.input && c.state !== DELIVERED) {
        c.chainMode = "";
        c.setState(WAITING, `Step ${c.step - 1} of this chain is no longer kept, so its answer can't be attached. `
          + "Remove this step, or draft it again.", now);
      }
    }
    this.options.ids.passing(cards);
    this.missions = this.loadMissions(data.missions);
    return { cards, requests: requestsFromJson(data.requests), missions: this.missions };
  }

  private read(path: string, readOnly: boolean): Json | null {
    let data: unknown;
    let why: string;
    try {
      const text = readFileSync(path, "utf8");
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
      why = unusable(data);
    } catch {
      why = "it can't be opened";
    }
    if (!why) return data as Json;
    if (readOnly) {
      this.problems.push(`The saved task cards couldn't be read (${why}).`);
      return null;
    }
    let where = "";
    try {
      renameSync(path, path + ".broken");
      where = ` It was kept as ${basename(path + ".broken")}.`;
    } catch {
      // left where it is
    }
    this.problems.push(`The saved task cards couldn't be read (${why}); starting empty.${where}`);
    return null;
  }

  private loadMissions(value: unknown): M[] {
    const codec = this.options.missions;
    const saved = arr(value);
    if (!codec) return [];
    const found = saved.map((d) => codec.fromJson(d)).filter((m): m is M => m !== null);
    if (found.length < saved.length) this.problems.push(`${saved.length - found.length} saved agent(s) couldn't be read and were left out.`);
    const missions = found.map((m) => codec.restored(m));
    codec.bumpIds(missions);
    return missions;
  }

  /** Writes everything, atomically and durably. A failure is noted once, not thrown: the window keeps working,
   *  it just can't remember. An agent's current step is always kept. */
  save(cards: readonly Card[], requests: readonly Json[], missions: readonly M[] = []): void {
    if (!this.path) return;
    const codec = this.options.missions;
    const agents = codec ? missions.slice(0, codec.keep) : [];
    const data = {
      version: VERSION, saved: this.options.clock(),
      cards: kept(cards, new Set(agents.flatMap((m) => codec!.cardsOf(m)).filter(Boolean))).map(cardToJson),
      requests: requests.slice(-8).map((r) => ({ ...r })),
      missions: agents.map((m) => codec!.toJson(m)),
    };
    try {
      writeDurably(this.path, JSON.stringify(data, null, 1));
    } catch (e) {
      const note = `Task cards can't be saved (${osReason(e)}); they last until the window closes.`;
      if (!this.problems.includes(note)) this.problems.push(note);
    }
  }
}

/** The cards worth keeping, in their order: the newest KEEP (delivered ones go first), every agent's current
 *  step, and the earlier steps a waiting step still needs. */
function kept(cards: readonly Card[], current: Set<string>): Card[] {
  const newest = [...cards].sort((a, b) =>
    Number(b.state !== DELIVERED) - Number(a.state !== DELIVERED) || (b.sentAt || 0) - (a.sentAt || 0)).slice(0, KEEP);
  const keep = new Set([...newest.map((c) => c.id), ...cards.filter((c) => current.has(c.id)).map((c) => c.id)]);
  const byId = new Map(cards.map((c) => [c.id, c]));
  for (let c of newest) {
    while (c.after && byId.has(c.after) && !keep.has(c.after) && !c.input) {
      keep.add(c.after);
      c = byId.get(c.after)!;
    }
  }
  return cards.filter((c) => keep.has(c.id));
}
