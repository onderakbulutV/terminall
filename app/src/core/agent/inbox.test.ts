import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { cardFromJson, cardToJson } from "./cardJson";
import { Dispatcher } from "./dispatch";
import {
  AWAITING, backgroundTarget, CardIds, CHAIN_AUTO, CHAIN_STEPS, DELIVERED, edit, FAILED, RUNNING, UNCERTAIN, WAITING, type Card,
} from "./drafts";
import { FakeProvider } from "./fakeProvider";
import { byProject, draft, FakeWorld, FakeWriter } from "./fixtures";
import { Inbox, KEEP, restored, type MissionCodec } from "./inbox";
import type { RawPlan } from "./plan";

let dir: string;
let path: string;
let world: FakeWorld;
let ids: CardIds;

beforeEach(() => {
  dir = tempDir();
  path = join(dir, "agent-inbox.json");
  world = new FakeWorld();
  ids = new CardIds();
});

/** A new window: fresh ids and an inbox reading the same file. */
function restart(at = path): { inbox: Inbox; cards: Card[]; ids: CardIds } {
  const fresh = new CardIds();
  const inbox = new Inbox({ path: at, ids: fresh, clock: world.clock });
  return { inbox, cards: inbox.load(world.now).cards, ids: fresh };
}

const save = (cards: Card[], at = path) => new Inbox({ path: at, ids, clock: world.clock }).save(cards, []);

/** Codex reports first, then Claude implements it: a chain of two steps. */
class ChainProvider extends FakeProvider {
  override async plan(): Promise<RawPlan> {
    return { questions: [], tasks: [
      { project: "mobile-app", agent: "codex", after: -1, goal: "Write a report", changes: [], constraints: [], acceptance: [], assumptions: [], source: "" },
      { project: "terminall", agent: "claude", after: 0, goal: "Implement the report", changes: [], constraints: [], acceptance: [], assumptions: [], source: "" },
    ] };
  }
}

describe("cards across restarts", () => {
  it("brings drafts back without their approval, and new cards get new ids", async () => {
    const cards = await draft(world, ids);
    const t = byProject(cards).terminall;
    edit(t, { constraints: ["Keep / working"] }, world.now);
    t.approved = t.binding();
    save(cards);
    const again = restart();
    const back = byProject(again.cards).terminall;
    expect([back.id, back.constraints, back.state, back.approved]).toEqual([t.id, ["Keep / working"], AWAITING, ""]);
    expect(back.target).toEqual(t.target);                          // the chosen session survives a restart
    expect(again.ids.next()).toBe("card-3");                        // no id clashes
  });

  it("brings a send cut short back as uncertain, never resent by itself", async () => {
    const cards = await draft(world, ids);
    const t = byProject(cards).terminall;
    const inbox = new Inbox({ path, ids, clock: world.clock });
    const writer = new FakeWriter(world);
    const dispatcher = new Dispatcher({ store: world, writer, clock: world.clock, sleep: async () => {},
      onChange: () => inbox.save(cards, []) });
    writer.onType = () => { throw new Error("terminALL stops while typing"); };
    dispatcher.approve(t);
    await dispatcher.dispatch(t);
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.cards.find((x: { id: string }) => x.id === t.id).sending_text).toBe(t.prompt());
    // the failure was saved too: put the file back as it was when terminALL stopped
    saved.cards.find((x: { id: string }) => x.id === t.id).state = "sending";
    writeFileSync(path, JSON.stringify(saved));
    const back = byProject(restart().cards).terminall;
    expect([back.state, back.sentText, back.sendingText]).toEqual([UNCERTAIN, t.prompt(), ""]);
    expect(back.note).toContain("stopped while sending");
    expect(new Dispatcher({ store: world, writer, clock: world.clock, sleep: async () => {} }).approve(back).why).toContain("choose Retry");
  });

  it("keeps a delivered card delivered", async () => {
    const cards = await draft(world, ids);
    const t = byProject(cards).terminall;
    t.state = DELIVERED;
    t.sentText = t.prompt();
    save(cards);
    expect(byProject(restart().cards).terminall.state).toBe(DELIVERED);
  });

  it("brings an automatic chain back approved step by step, its later step still waiting", async () => {
    const cards = await draft(world, ids, "Have Codex write a report, then have Claude implement it.", new ChainProvider());
    const [first, second] = cards;
    for (const c of cards) c.chainMode = CHAIN_AUTO;
    first.state = DELIVERED;
    save(cards);
    const [one, two] = restart().cards;
    expect([one.id, two.id, two.after, one.state]).toEqual([first.id, second.id, first.id, DELIVERED]);
    expect([two.state, two.chainMode]).toEqual([WAITING, CHAIN_STEPS]);
  });

  it("keeps a step whose earlier step is gone waiting, and says why", async () => {
    const cards = await draft(world, ids, "Have Codex write a report, then have Claude implement it.", new ChainProvider());
    save(cards.slice(1));
    const [left] = restart().cards;
    expect(left.state).toBe(WAITING);
    expect(left.note).toContain("no longer kept");
    expect(left.chainMode).toBe("");
  });

  it("brings back a background run that terminALL's stop ended for review, with what it changed unknown", async () => {
    const card = (await draft(world, ids))[0];
    card.target = backgroundTarget("claude", card.root);
    card.state = RUNNING;
    card.sentText = card.prompt();
    card.runStart = { head: "abc" };
    card.runApprovals = [{ id: "a1", kind: "command", title: "Run tests", detail: "npm test" }];
    const back = restored(card, world.now);
    expect([back.state, back.runApprovals, back.runChanges.state]).toEqual([AWAITING, [], "incomplete"]);
    expect(back.note).toContain("ran in the background before");
    expect(back.log.some((l) => l[1] === FAILED && l[2].includes("stopped the run too"))).toBe(true);
  });
});

describe("the file", () => {
  it("sets an unreadable inbox aside and says so", () => {
    writeFileSync(path, "{ not json");
    const { inbox, cards } = restart();
    expect(cards).toEqual([]);
    expect(inbox.problems[0]).toContain("couldn't be read");
    expect(readFileSync(path + ".broken", "utf8")).toBe("{ not json");
    expect(existsSync(path)).toBe(false);
  });

  it("reads a broken inbox for the report without moving it", () => {
    writeFileSync(path, "{ broken");
    const inbox = new Inbox({ path, ids, clock: world.clock });
    expect(inbox.load(world.now, true)).toEqual({ cards: [], requests: [], missions: [] });
    expect(existsSync(path)).toBe(true);
    expect(existsSync(path + ".broken")).toBe(false);
  });

  it("keeps nothing in the demo", async () => {
    const inbox = new Inbox({ path: null, ids, clock: world.clock });
    inbox.save(await draft(world, ids), []);
    expect(inbox.load(world.now).cards).toEqual([]);
  });

  it("leaves out the cards it can't read, and says how many", () => {
    writeFileSync(path, JSON.stringify({ version: 1, cards: [{ id: "card-1", goal: "Fine" }, { id: 3 }, "junk"], requests: [{ ts: 1 }, 2] }));
    const { inbox, cards } = restart();
    const loaded = inbox.load(world.now);
    expect(cards.map((c) => c.id)).toEqual(["card-1"]);
    expect(inbox.problems[0]).toBe("2 saved task card(s) couldn't be read and were left out.");
    expect(loaded.requests).toEqual([{ ts: 1 }]);
  });

  it("writes the Python app's format, and reads every field back with its type checked", async () => {
    const card = (await draft(world, ids))[0];
    card.chainMode = CHAIN_STEPS;
    card.sentBefore = [1.5];
    card.log = [[1, "a", "b"]];
    const json = cardToJson(card);
    expect(Object.keys(json)).toEqual(expect.arrayContaining(["chain_mode", "sent_before", "run_changes", "target", "log"]));
    expect(json).not.toHaveProperty("choices");
    const back = cardFromJson(JSON.parse(JSON.stringify(json)))!;
    expect(cardToJson(back)).toEqual(json);
    const odd = cardFromJson({ ...json, step: "2", sent_at: 3, changes: ["ok", 4], log: [[1, "a"], [2, "b", "c"]], target: { sid: "x" } })!;
    expect([odd.step, odd.sentAt, odd.changes, odd.log, odd.target]).toEqual([0, 3, ["ok"], [[2, "b", "c"]], null]);
  });

  it("keeps the newest cards, undelivered first, and the earlier steps a waiting step needs", async () => {
    const cards: Card[] = [];
    for (let i = 0; i < KEEP + 5; i++) {
      const c = (await draft(world, ids))[0];
      c.state = DELIVERED;
      c.sentAt = i;
      cards.push(c);
    }
    const waiting = (await draft(world, ids))[0];
    waiting.after = cards[0].id;                 // the oldest: dropped, unless a waiting step needs it
    waiting.step = 2;
    save([...cards, waiting]);
    const kept = restart().cards.map((c) => c.id);
    expect(kept).toHaveLength(KEEP + 1);
    expect(kept).toContain(cards[0].id);
    expect(kept).toContain(waiting.id);
    expect(kept).not.toContain(cards[1].id);
  });

  it("notes once that it can't save, and keeps working", async () => {
    mkdirSync(path + ".tmp");                    // the temporary file can't be written
    const inbox = new Inbox({ path, ids, clock: world.clock });
    const cards = await draft(world, ids);
    inbox.save(cards, []);
    inbox.save(cards, []);
    expect(inbox.problems).toHaveLength(1);
    expect(inbox.problems[0]).toMatch(/^Task cards can't be saved \(.+\); they last until the window closes\.$/);
  });
});

describe("agents kept beside the cards", () => {
  interface Mission { id: string; card: string }
  const codec: MissionCodec<Mission> = {
    keep: 20,
    fromJson: (d) => (typeof d === "object" && d && typeof (d as Mission).id === "string" ? (d as Mission) : null),
    toJson: (m) => ({ ...m }),
    restored: (m) => ({ ...m, id: m.id + "-restored" }),
    bumpIds: () => {},
    cardsOf: (m) => [m.card],
  };

  it("are saved and restored through the codec, and an agent's current step is always kept", async () => {
    const cards = await draft(world, ids);
    const inbox = new Inbox<Mission>({ path, ids, clock: world.clock, missions: codec });
    inbox.save(cards, [{ ts: 1, text: "request" }], [{ id: "agent-1", card: cards[0].id }]);
    const again = new Inbox<Mission>({ path, ids: new CardIds(), clock: world.clock, missions: codec });
    writeFileSync(path, readFileSync(path, "utf8").replace('"missions": [', '"missions": [7, '));
    const loaded = again.load(world.now);
    expect(loaded.missions).toEqual([{ id: "agent-1-restored", card: cards[0].id }]);
    expect(again.missions).toEqual(loaded.missions);
    expect(again.problems).toEqual(["1 saved agent(s) couldn't be read and were left out."]);
    expect(loaded.requests).toEqual([{ ts: 1, text: "request" }]);
  });
});
