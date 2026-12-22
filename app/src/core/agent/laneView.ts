// What the window shows of an agent's steps that run side by side: one lane each. Reads only.
import { basename } from "node:path";
import type { AgentLane, AgentLanes } from "@shared/agent";
import type { AgentChat } from "./chat";
import type { Card } from "./drafts";
import { NEEDS_YOU, type Mission } from "./missions";
import { FAILED, JOINED, MAKING, OUTSIDE, READY, roundUnderWay, underWay, type Piece } from "./pieceState";
import type { AutoMode } from "./supervisorAuto";
import { WORKER_NAMES } from "./types";

/** The lanes of the agent's round, while they work and while it waits for you with work of theirs not in the project. */
export function lanesOf(chat: Pick<AgentChat, "find">, auto: Pick<AutoMode, "heldOf">, m: Mission): AgentLanes | null {
  const pieces = m.pieces.filter((p) => p.round === m.round);
  const going = roundUnderWay(m);
  if (!pieces.length || m.card || !(going || m.state === NEEDS_YOU)) return null;
  const lanes = pieces.map((p) => laneOf(m, p, chat.find(p.card), auto));
  if (!going && lanes.every((l) => l.state === "joined" || l.state === "unchanged")) return null;
  return { round: m.round, joining: going && !underWay(m).length ? m.note : "", lanes };
}

function laneOf(m: Mission, p: Piece, card: Card | undefined, auto: Pick<AutoMode, "heldOf">): AgentLane {
  const slot = m.type().sub(p.slot);
  const agent = card?.target?.agent || card?.agent;
  return {
    id: p.id, slot: p.slot, label: slot?.label || p.id, card: card?.id ?? "", state: stateOf(p, card), note: p.note,
    goal: card?.goal ?? "", worker: slot ? WORKER_NAMES[slot.worker] : agent && Object.hasOwn(WORKER_NAMES, agent) ? WORKER_NAMES[agent as keyof typeof WORKER_NAMES] : "",
    model: card?.model ?? "", effort: card?.effort ?? "", writes: [...p.writes],
    folder: p.path ? basename(p.path) : "", branch: p.branch,
    kept: p.path !== "" && (p.state === FAILED || p.state === OUTSIDE), held: auto.heldOf(m, card),
  };
}

/** How one of the steps stands, as the window says it. */
export function stateOf(p: Piece, card: Card | undefined): AgentLane["state"] {
  if (p.state === MAKING) return "starting";
  if (p.state === JOINED) return "joined";
  if (p.state === OUTSIDE) return "outside";
  if (p.state === READY) return p.path || p.commit ? "ready" : "unchanged";
  if (p.state === FAILED) return card?.stoppedAt && !card.stopWhy ? "stopped" : "failed";
  return p.conflict.length ? "settling" : "working";
}
