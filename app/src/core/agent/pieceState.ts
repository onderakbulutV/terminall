// A piece: one of an agent's steps that run side by side. Kept with the agent, so a restart still knows where its work is.
import { arr, isObject, type Json } from "../json";
import type { AgentChat } from "./chat";
import type { Card } from "./drafts";
import type { Mission } from "./missions";

export const MAKING = "making", WORKING = "working", READY = "ready", OUTSIDE = "outside", FAILED = "failed";
/** ready: it stayed within its files; outside: it didn't, or that can't be told. */
const STATES = [MAKING, WORKING, READY, OUTSIDE, FAILED] as const;
export type PieceState = (typeof STATES)[number];

export interface Piece {
  round: number;
  id: string;                // the step's id in its decision
  slot: string;
  root: string;              // the project
  writes: string[];
  state: PieceState;
  note: string;              // why it is outside or failed
  outside: string[];         // what it changed outside its files
  card: string;              // its step's card ("" until its worktree is there)
  path: string;              // its worktree ("" before it is made, and once it is removed)
  branch: string;
  base: string;              // the commit it was made at
  ports: number;             // the first port of its range (0 for none)
}

const TEXTS = ["id", "slot", "root", "note", "card", "path", "branch", "base"] as const;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const texts = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === "string");

export function readPieces(value: unknown): Piece[] {
  return arr(value).filter(isObject).filter((p) => TEXTS.every((k) => typeof p[k] === "string") && isNum(p.round) && isNum(p.ports)
    && (STATES as readonly unknown[]).includes(p.state)).map((p) => ({ ...p, writes: texts(p.writes), outside: texts(p.outside) }) as unknown as Piece);
}

export const restoredPiece = (p: Piece): Piece => (p.state === MAKING
  ? { ...p, state: FAILED, ports: 0, note: "terminALL stopped before this step started." } : p);

const going = (p: Piece): boolean => p.state === MAKING || p.state === WORKING;

/** The pieces of the agent's current round that haven't ended. */
export const underWay = (m: Mission): Piece[] => m.pieces.filter((p) => p.round === m.round && going(p));

/** The pieces whose work is still only in a worktree of its own. */
export const apart = (m: Mission): Piece[] => m.pieces.filter((p) => p.path !== "" && !going(p));

/** The cards of the agent's current step, or of its steps that run side by side. */
export function currentCards(chat: Pick<AgentChat, "find">, m: Mission): Card[] {
  const ids = m.card && m.reported !== m.card ? [m.card] : underWay(m).map((p) => p.card);
  return ids.flatMap((id) => (id ? chat.find(id) ?? [] : []));
}

/** Pieces as an agent keeps them: every one whose work is still apart, and the newest of the others. */
export function keptPieces(pieces: readonly Piece[], last = 12): Piece[] {
  return pieces.filter((p, i) => p.path !== "" || going(p) || i >= pieces.length - last);
}

export const piecesJson = (pieces: readonly Piece[]): Json[] => pieces.map((p) => ({ ...p }));
