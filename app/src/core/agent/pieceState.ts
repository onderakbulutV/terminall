// A piece: one of an agent's steps that run side by side. Kept with the agent, so a restart still knows where its work is.
import { arr, isObject, type Json } from "../json";
import type { AgentChat } from "./chat";
import type { Card } from "./drafts";
import { STEP, type Mission } from "./missions";

export const MAKING = "making", WORKING = "working", READY = "ready", JOINED = "joined", OUTSIDE = "outside", FAILED = "failed";
/** ready: it stayed within its files; joined: its work is in the project; outside: it left its files, or that can't be told. */
const STATES = [MAKING, WORKING, READY, JOINED, OUTSIDE, FAILED] as const;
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
  into: string;              // the branch its work goes to
  commit: string;            // its work on its own branch, once terminALL committed it ("" before, and once that is deleted)
  ports: number;             // the first port of its range (0 for none)
  conflict: string[];        // files its work conflicted in with newer commits: one step may settle that, once
  own: string;               // its work's commit from before that step ("" when there was none)
}

const TEXTS = ["id", "slot", "root", "note", "card", "path", "branch", "base", "into", "commit", "own"] as const;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const texts = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === "string");

export function readPieces(value: unknown): Piece[] {
  return arr(value).filter(isObject).filter((p) => TEXTS.every((k) => typeof p[k] === "string") && isNum(p.round) && isNum(p.ports)
    && (STATES as readonly unknown[]).includes(p.state)).map((p) => ({ ...p, writes: texts(p.writes), outside: texts(p.outside), conflict: texts(p.conflict) }) as unknown as Piece);
}

export const restoredPiece = (p: Piece): Piece => (p.state === MAKING
  ? { ...p, state: FAILED, ports: 0, note: "terminALL stopped before this step started." } : p);

const going = (p: Piece): boolean => p.state === MAKING || p.state === WORKING;

/** The pieces of the agent's current round that haven't ended. */
export const underWay = (m: Mission): Piece[] => m.pieces.filter((p) => p.round === m.round && going(p));

/** The agent's round is one of steps side by side, and they or putting their work together haven't ended. */
export const roundUnderWay = (m: Mission): boolean => m.state === STEP && !m.card && m.pieces.some((p) => p.round === m.round);

/** The pieces whose work can be used and isn't in the project yet. */
export const apart = (m: Mission): Piece[] => m.pieces.filter((p) => p.path !== "" && p.state === READY);

/** Where an agent that ended left work that isn't in the project, for its note ("" when there is none). */
export function leftOutLine(m: Mission): string {
  const branches = m.pieces.filter((p) => p.path !== "" && p.state !== JOINED).map((p) => p.branch);
  return branches.length ? ` Not in the project, and kept in worktrees of their own: ${branches.join(", ")}.` : "";
}

/** The local branches that still hold an agent's work, also what is in the project but not committed there. */
export const keptBranches = (m: Mission): string[] => m.pieces.filter((p) => p.branch !== "" && (p.path !== "" || p.commit !== "")).map((p) => p.branch);

/** The cards of the agent's current step, or of its steps that run side by side. */
export function currentCards(chat: Pick<AgentChat, "find">, m: Mission): Card[] {
  const ids = m.card && m.reported !== m.card ? [m.card] : underWay(m).map((p) => p.card);
  return ids.flatMap((id) => (id ? chat.find(id) ?? [] : []));
}

/** Pieces as an agent keeps them: every one whose work is still apart, and the newest of the others. */
export function keptPieces(pieces: readonly Piece[], last = 12): Piece[] {
  return pieces.filter((p, i) => p.path !== "" || p.commit !== "" || going(p) || i >= pieces.length - last);
}

export const piecesJson = (pieces: readonly Piece[]): Json[] => pieces.map((p) => ({ ...p }));
