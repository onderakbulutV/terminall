import { beforeEach, describe, expect, it } from "vitest";
import { Dispatcher } from "./dispatch";
import {
  attach, AWAITING, BLOCKED, CardIds, CHAIN_STEPS, chainRevision, DELIVERED, FAILED, findPrompt, SENDING, UNCERTAIN, type Card,
} from "./drafts";
import { byProject, CODEX_SID, draft, FakeWorld, FakeWriter } from "./fixtures";

let world: FakeWorld;
let writer: FakeWriter;
let dispatcher: Dispatcher;
let saved: string[];
let ids: CardIds;

beforeEach(() => {
  world = new FakeWorld();
  writer = new FakeWriter(world);
  saved = [];
  ids = new CardIds();
  dispatcher = new Dispatcher({ store: world, writer, clock: world.clock, sleep: async () => {}, confirmWait: 2,
    onChange: (card) => saved.push(`${card.state}|${card.sendingText ? "typing" : ""}`) });
});

async function cards(): Promise<Record<string, Card>> {
  return byProject(await draft(world, ids));
}

const on = (tty: string) => writer.calls.filter((c) => c[1] === tty);

describe("sending", () => {
  it("sends two projects' cards one at a time, each only to its own session", async () => {
    const { terminall: t, "mobile-app": p } = await cards();
    expect(writer.calls).toEqual([]);                                      // nothing typed before approval
    expect(dispatcher.approve(t).ok).toBe(true);
    expect(await dispatcher.dispatch(t)).toBe(DELIVERED);
    expect(on("ttys001")).toEqual([["type", "ttys001", t.prompt()], ["enter", "ttys001", ""]]);
    expect([on("ttys002"), p.state]).toEqual([[], AWAITING]);
    expect(dispatcher.approve(p).ok).toBe(true);
    expect(await dispatcher.dispatch(p)).toBe(DELIVERED);
    expect(on("ttys002")).toEqual([["type", "ttys002", p.prompt()], ["enter", "ttys002", ""]]);
    expect(world.flows).toEqual([[t.target!.sid, "dash"], [t.target!.sid, "enter"], [CODEX_SID, "dash"], [CODEX_SID, "enter"]]);
  });

  it("saves the card with the text it is about to type before typing", async () => {
    const { terminall: t } = await cards();
    let onDisk = "";
    writer.onType = () => (onDisk = saved[saved.length - 1]);
    dispatcher.approve(t);
    await dispatcher.dispatch(t);
    expect(onDisk).toBe(`${SENDING}|typing`);
  });

  it("sends one card at a time, in order", async () => {
    const { terminall: t, "mobile-app": p } = await cards();
    dispatcher.approve(t);
    dispatcher.approve(p);
    const active: (string | null)[] = [];
    writer.onType = () => active.push(dispatcher.active);
    await Promise.all([dispatcher.dispatch(t), dispatcher.dispatch(p)]);
    expect(active).toEqual([t.target!.sid, CODEX_SID]);
    expect(writer.calls.map((c) => c[0] + c[1])).toEqual(["typettys001", "enterttys001", "typettys002", "enterttys002"]);
    expect(dispatcher.active).toBeNull();
  });

  it("blocks a card whose session shows a menu or closed, and leaves the other card alone", async () => {
    const { terminall: t, "mobile-app": p } = await cards();
    writer.problems.set("ttys002", "A menu is open in mobile-app — answer it first.");
    dispatcher.approve(p);
    expect(await dispatcher.dispatch(p)).toBe(BLOCKED);
    expect(p.note).toBe("A menu is open in mobile-app — answer it first. Nothing was sent.");
    writer.problems.clear();
    world.codex.live = false;
    dispatcher.approve(p);
    expect(await dispatcher.dispatch(p)).toBe(BLOCKED);
    expect(p.note).toBe("mobile-app has closed. Nothing was sent.");
    expect(on("ttys002")).toEqual([]);
    dispatcher.approve(t);
    expect([await dispatcher.dispatch(t), p.state]).toEqual([DELIVERED, BLOCKED]);
  });

  it("blocks a busy or asking session", async () => {
    const { terminall: t } = await cards();
    world.claude.status = "working";
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(BLOCKED);
    expect(t.note).toContain("is busy. Approve again when it's idle");
    world.claude.status = "input?";
    world.claude.doing = "Bash: rm -rf build";
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(BLOCKED);
    expect(t.note).toContain("is waiting for an answer (Bash: rm -rf build)");
    expect(writer.calls).toEqual([]);
  });

  it("blocks a session that changed process or folder since approval", async () => {
    const { terminall: t } = await cards();
    world.claude.pid = 1;
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(BLOCKED);
    expect(t.note).toContain("is no longer the session this card was approved for");
    world.claude.pid = 4242;
    world.claude.cwd = "/Users/test/elsewhere";
    dispatcher.approve(t);
    await dispatcher.dispatch(t);
    expect(t.note).toContain("now works in another folder");
  });

  it("fails a card that can't be typed, leaving the other card alone", async () => {
    const { terminall: t, "mobile-app": p } = await cards();
    writer.failType = "the terminal is gone";
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(FAILED);
    expect([t.note, t.sendingText, t.sentText, p.state]).toEqual(["Couldn't type into terminall-7: the terminal is gone.", "", "", AWAITING]);
  });

  it("calls text that reached the terminal but never showed uncertain, never failed", async () => {
    const { terminall: t } = await cards();
    writer.typedButUnseen = true;
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(UNCERTAIN);
    expect(t.note).toBe("Typed, but the text isn't on terminall-7's input line — nothing was submitted. Check the session before retrying.");
    expect([t.sentText, writer.calls.map((c) => c[0])]).toEqual([t.prompt(), ["type"]]);
    expect(dispatcher.approve(t).ok).toBe(false);                          // only an explicit retry sends it again
  });

  it("stops before the Enter when a menu opens after typing", async () => {
    const { "mobile-app": p } = await cards();
    writer.onType = (tty, text) => { if (text) writer.problems.set(tty, "A menu opened."); };
    dispatcher.approve(p);
    expect(await dispatcher.dispatch(p)).toBe(BLOCKED);
    expect(p.note).toBe("A menu opened. Not submitted — the text is in mobile-app's input box.");
    expect(writer.calls).toEqual([["type", "ttys002", p.prompt()]]);       // no Enter
    expect(p.sentText).toBe(p.prompt());                                   // typed: a retry is explicit
  });

  it("says when the text replaced a draft in the box", async () => {
    const { terminall: t } = await cards();
    writer.input.set("ttys001", "half a message");
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(DELIVERED);
    expect(t.log.find((l) => l[1] === "staged")?.[2]).toBe("Typed into terminall-7's input box, in place of the text that was there.");
  });

  it("turns an unexpected error into a failure", async () => {
    const { terminall: t } = await cards();
    writer.onType = () => { throw new TypeError("boom"); };
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(FAILED);
    expect([t.note, dispatcher.active]).toEqual(["Unexpected error: TypeError", null]);
  });
});

describe("approval", () => {
  it("binds the approval: an edit after it blocks the send, and a second click does nothing", async () => {
    const { terminall: t } = await cards();
    expect(dispatcher.approve(t).ok).toBe(true);
    expect(dispatcher.approve(t)).toEqual({ ok: false, why: "This card is already on its way." });
    t.goal = "Something else";
    expect(await dispatcher.dispatch(t)).toBe(BLOCKED);
    expect(t.note).toContain("session changed. Approve it again");
    expect(writer.calls).toEqual([]);
  });

  it("refuses a card that changed since the page showed it", async () => {
    const { terminall: t } = await cards();
    expect(dispatcher.approve(t, { shown: ["an older prompt", t.target!.sid] }).why).toContain("changed since it was shown");
    expect(dispatcher.approve(t, { shown: [t.prompt(), "another"] }).ok).toBe(false);
    expect(dispatcher.approve(t, { shown: [t.prompt(), t.target!.sid] }).ok).toBe(true);
  });

  it("needs an explicit retry after an unconfirmed delivery, and after any typing", async () => {
    const { terminall: t } = await cards();
    writer.onSubmit = () => {};                                            // the session never records it
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(UNCERTAIN);
    expect(t.note).toContain("hasn't recorded the prompt yet");
    expect(dispatcher.approve(t).why).toBe("This card was typed into its session before: check the session, then choose Retry.");
    t.state = AWAITING;
    expect(dispatcher.approve(t).ok).toBe(false);                          // even after an edit
    expect(dispatcher.approve(t, { retry: true }).ok).toBe(true);
  });

  it("says when the session's history can't be seen", async () => {
    const { "mobile-app": p } = await cards();
    world.codex.main = null;
    dispatcher.approve(p);
    expect(await dispatcher.dispatch(p)).toBe(UNCERTAIN);
    expect(p.note).toContain("can't see mobile-app's history");
  });

  it("refuses a card without a session, a lost session, or a chain that wasn't approved", async () => {
    world.codex.live = false;
    const { "mobile-app": p, terminall: t } = await cards();
    expect(dispatcher.approve(p).ok).toBe(false);
    t.targetLost = "terminall-7 has closed — choose another session.";
    t.state = AWAITING;
    expect(dispatcher.approve(t).why).toBe(t.targetLost);
    t.targetLost = "";
    t.chain = "chain-1";
    expect(dispatcher.approve(t).why).toBe("Approve the chain first: its steps and the sessions they go to.");
    t.chainMode = CHAIN_STEPS;
    t.chainRev = chainRevision([t]);
    expect(dispatcher.approve(t, { chainRev: chainRevision([t]) }).ok).toBe(true);
  });

  it("keeps a later step until the earlier answer is attached", async () => {
    const { terminall: t } = await cards();
    t.after = "card-0";
    t.state = AWAITING;
    expect(dispatcher.approve(t).why).toBe("This step waits for the earlier step's answer.");
    attach(t, "The report.", "Codex");
    expect(dispatcher.approve(t).ok).toBe(true);
  });
});

describe("delivery", () => {
  it("doesn't take the same text typed earlier by hand for delivery", async () => {
    const { terminall: t } = await cards();
    world.claude.main!.turns.push({ ts: world.now - 60, role: "user", text: t.prompt() });
    writer.onSubmit = () => {};
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(UNCERTAIN);
    expect(t.sentBefore).toEqual([world.now - 60]);
    expect(dispatcher.recorded(t)).toBe(false);
  });

  it("confirms a late record without sending again", async () => {
    const { terminall: t } = await cards();
    writer.onSubmit = () => {};
    dispatcher.approve(t);
    await dispatcher.dispatch(t);
    const sends = writer.calls.length;
    world.record("ttys001", t.sentText);
    expect(dispatcher.recorded(t)).toBe(true);
    expect(findPrompt(t, dispatcher.turns(t)).index).toBe(1);
    expect(writer.calls.length).toBe(sends);
  });

  it("waits for the record, rescanning between reads", async () => {
    const { terminall: t } = await cards();
    let reads = 0;
    writer.onSubmit = () => {};
    world.refresh = async () => {
      reads += 1;
      if (reads === 3) world.record("ttys001", t.prompt());
    };
    dispatcher.approve(t);
    expect(await dispatcher.dispatch(t)).toBe(DELIVERED);
    expect(reads).toBe(3);                    // once before the Enter, then until it shows
  });
});
