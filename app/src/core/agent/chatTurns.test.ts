// The turn after a delivered prompt, read from real dashboard sessions (raw statuses, the record's interrupt).
import { describe, expect, it } from "vitest";
import { RAW_BUSY, RAW_IDLE, RAW_SHELL, Session } from "../claude/session";
import { Transcript } from "../claude/transcript";
import { DEFAULT_SETTINGS } from "../settings";
import { BUSY, DONE, INTERRUPTED, TurnReader, UNSEEN } from "./chatTurns";
import type { ChatWorld } from "./chatWorld";
import { DELIVERED, newCard } from "./drafts";

function session(agent: "claude" | "codex", status: string): Session {
  const main = new Transcript("/x.jsonl", { home: "/Users/test" });
  return new Session({ sid: "s1", name: "terminall-7", cwd: "/Users/test/code/terminall", live: true, status, pid: 1,
    tty: "ttys001", started: 0, statusSince: 0, main, agents: [], agent }, DEFAULT_SETTINGS);
}

function world(s: Session): ChatWorld {
  return { sessions: [s], folders: [], folderExists: () => true, gitRoot: () => null, runsHere: () => true, find: (sid) => (sid === s.sid ? s : undefined),
    refresh: async () => {}, addFlow: () => {} };
}

function sent(s: Session) {
  const card = newCard("card-1", "terminall", "Add a palette");
  card.target = { sid: s.sid, name: s.name, agent: s.agent, pid: 1, tty: "ttys001", root: s.cwd, linked: true };
  card.state = DELIVERED;
  card.sentText = card.prompt();
  s.main!.turns.push({ ts: 100, role: "user", text: card.sentText }, { ts: 101, role: "assistant", text: "1. Add an index." });
  return card;
}

describe("a delivered step's turn in a real session", () => {
  it("is over only once Claude Code is idle, and a background shell doesn't hold it", () => {
    const s = session("claude", RAW_BUSY);
    const card = sent(s);
    const reader = new TurnReader(world(s), () => 200, 0);
    expect(reader.turn(card).outcome).toBe(BUSY);
    s.status = RAW_SHELL;                     // the turn is over; a background command still runs
    expect(reader.turn(card)).toEqual({ outcome: DONE, texts: ["1. Add an index."] });
    s.status = RAW_IDLE;
    expect(reader.turn(card).outcome).toBe(DONE);
  });

  it("of Codex is interrupted when its record says the turn was aborted, and unseen without the prompt", () => {
    const s = session("codex", RAW_IDLE);
    const card = sent(s);
    const reader = new TurnReader(world(s), () => 200, 0);
    expect(reader.turn(card).outcome).toBe(DONE);
    s.main!.lastInterrupt = 102;
    expect(reader.turn(card).outcome).toBe(INTERRUPTED);
    s.main!.turns.splice(0);
    expect(reader.turn(card).outcome).toBe(UNSEEN);
  });

  it("ends its answer at the next prompt", () => {
    const s = session("claude", RAW_IDLE);
    const card = sent(s);
    s.main!.turns.push({ ts: 102, role: "user", text: "something else" }, { ts: 103, role: "assistant", text: "Other." });
    expect(new TurnReader(world(s), () => 200, 0).turn(card).texts).toEqual(["1. Add an index."]);
  });
});
