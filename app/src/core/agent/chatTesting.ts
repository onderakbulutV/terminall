// Test helpers for the chat and the agents: a chat over the simulated sessions (fixtures.ts), sessions that answer,
// background runs a test drives, and a git that reads nothing. Synthetic data only.
import type { Snapshot } from "../git/snapshot";
import type { RunChanges } from "../git/runChanges";
import { AgentChat, type ChatOptions } from "./chat";
import type { RunGit } from "./chatWorld";
import type { Card } from "./drafts";
import { FakeProvider } from "./fakeProvider";
import { FakeWorld, FakeWriter, type FakeSession } from "./fixtures";
import type { Provider } from "./plan";
import { FakeRun, Runner, type EventSink } from "./runs";

export const RULES = "Commit in one sentence.";
export const CHAIN_REQUEST = "Have Codex write a report for mobile-app, then have Claude implement it in terminall.";

/** A git with no worktrees: every run's summary says so. */
export const NO_GIT: RunGit = { snapshot: async () => null, compare: () => { throw new Error("no git here"); } };

/** A git over snapshots a test sets by folder. */
export class FakeGit implements RunGit {
  snaps = new Map<string, Snapshot>();
  fail = false;
  snapshot = async (root: string): Promise<Snapshot | null> => {
    if (this.fail) throw Object.assign(new Error("git is gone"), { name: "OSError" });
    return this.snaps.get(root) ?? null;
  };
  compare = (start: Snapshot, end: Snapshot): RunChanges => ({
    commits: [], moreCommits: 0, moreFiles: 0, ambiguous: "", partial: false, startBranch: "", endBranch: "",
    startHead: start.head, endHead: end.head,
    files: Object.keys(end.dirty).filter((p) => start.dirty[p] !== end.dirty[p]).sort()
      .map((path) => ({ path, status: "added", old: null, committed: false, uncommitted: true })),
  });
}

/** A runner whose runs are FakeRuns the test drives. */
export class Runs {
  made: FakeRun[] = [];
  runner: Runner;

  constructor(agents: string[] = ["claude", "codex"]) {
    this.runner = new Runner(new Map(agents.map((a) => [a, (root: string, sink: EventSink) => {
      const run = new FakeRun(root, sink, a);
      this.made.push(run);
      return run;
    }])), () => true);
  }
}

export interface TestChat {
  world: FakeWorld;
  writer: FakeWriter;
  chat: AgentChat;
}

/** A chat over a fresh simulated world (or the one given), drafting with `provider`. */
export function testChat(options: Partial<Omit<ChatOptions, "provider" | "rules">> & { provider?: Provider; world?: FakeWorld;
  rules?: string } = {}): TestChat {
  const world = options.world ?? new FakeWorld();
  const writer = options.writer instanceof FakeWriter ? options.writer : new FakeWriter(world);
  const provider = options.provider ?? new FakeProvider();
  const rules = options.rules ?? "";
  const chat = new AgentChat({
    world, writer, clock: world.clock, sleep: async () => {}, confirmWait: 2, git: NO_GIT, settled: 0,
    ...options, provider: async () => provider, rules: () => rules,
  });
  return { world, writer, chat };
}

/** The chat's cards by project. */
export const byProject = (chat: AgentChat): Record<string, Card> => Object.fromEntries(chat.cards.map((c) => [c.project, c]));

/** The session writes an answer after its last prompt and ends its turn (idle). */
export function answers(world: FakeWorld, s: FakeSession, text: string, interrupted = false): void {
  world.now += 1;
  s.main!.turns.push({ ts: world.now, role: "assistant", text });
  if (interrupted) s.main!.lastInterrupt = world.now;
  s.status = "idle";
}

/** Lets the work a run's events started (recording its end) finish. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Approves and sends a card; resolves to its state ("refused: why" when it wasn't approved). */
export async function approveAndSend(chat: AgentChat, card: Card, retry = false): Promise<string> {
  const { ok, why, card: c } = chat.approve(card.id, retry);
  return ok && c ? chat.send(c) : `refused: ${why}`;
}
