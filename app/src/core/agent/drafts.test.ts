import { beforeEach, describe, expect, it } from "vitest";
import {
  attach, AWAITING, backgroundTarget, Card, CardIds, chainRevision, check, DELIVERED, edit, findPrompt, MAX_INPUT,
  MAX_ITEMS, MAX_PROMPT, NEEDS_INPUT, newCard, render, SENDING, targetLabel, WAITING, type Target,
} from "./drafts";
import { REPORT_INSTRUCTION } from "./protocol";

const NOW = 1_765_000_000;
const target: Target = { sid: "s1", name: "terminall-7", agent: "claude", pid: 4242, tty: "ttys001", root: "/code/terminall", linked: true };
let ids: CardIds;

beforeEach(() => {
  ids = new CardIds();
});

function ready(): Card {
  const card = newCard(ids.next(), "terminall", "Add a command palette", { changes: ["Open it with ⌘K"] });
  card.root = target.root;
  card.target = target;
  check(card, NOW);
  return card;
}

describe("a card's text", () => {
  it("drops whatever could press keys, and keeps each item on one line", () => {
    const card = newCard(ids.next(), "terminall", "Goal\x1b[201~ with keys", { changes: ["\x03stop", "  ", "two\nlines\twith space"] });
    expect(card.prompt()).not.toContain("\x1b");
    expect(card.prompt()).not.toContain("\x03");
    expect(card.changes).toEqual(["stop", "two lines withspace"]);
    expect(card.goal).toBe("Goal[201~ with keys");
  });

  it("numbers each section on a single line", () => {
    const card = newCard(ids.next(), "terminall", "Add a palette", { changes: ["Open it", "Close it"], constraints: ["Keep / working"],
      acceptance: ["Tests pass"] });
    expect(render(card)).toBe("[terminall] Goal: Add a palette Requested changes: (1) Open it (2) Close it "
      + "Constraints: (1) Keep / working Acceptance criteria: (1) Tests pass");
  });

  it("ends with the earlier step's answer, an agent's report instruction and the rules, in that order", () => {
    const card = newCard(ids.next(), "api", "Add a rate limiter", { changes: ["Limit /login"] });
    const plain = card.prompt();
    card.rules = "Commit in one sentence.";
    expect(card.prompt()).toBe(`${plain} Rules: Commit in one sentence.`);
    card.owner = "agent-1";
    expect(card.prompt()).toBe(`${plain} ${REPORT_INSTRUCTION} Rules: Commit in one sentence.`);
    attach(card, "The report.", "Codex · mobile-app (ttys002)");
    expect(card.prompt()).toBe(`${plain} Result of the earlier step (Codex · mobile-app (ttys002)): The report. ${REPORT_INSTRUCTION} `
      + "Rules: Commit in one sentence.");
  });

  it("caps the prompt and the items, counting characters", () => {
    const card = newCard(ids.next(), "p", "é".repeat(700), { changes: Array(20).fill("x") });
    expect([...card.goal].length).toBe(600);
    expect(card.changes).toHaveLength(MAX_ITEMS);
    card.changes = Array(12).fill("y".repeat(600));
    expect([...render(card)].length).toBe(MAX_PROMPT);
  });

  it("cuts a long answer at its start, and says how much", () => {
    const card = newCard(ids.next(), "p", "Implement it");
    attach(card, "a".repeat(10) + "b".repeat(MAX_INPUT), "Codex");
    expect(card.input).toBe("b".repeat(MAX_INPUT));
    expect(card.inputCut).toBe(10);
    expect(card.prompt()).toContain("[its first 10 characters were cut; they are in that session]");
  });
});

describe("approval binding", () => {
  it("binds the exact prompt and session, and an edit takes the approval back", () => {
    const card = ready();
    expect(card.state).toBe(AWAITING);
    card.approved = card.binding();
    const problems = edit(card, { goal: "Add a command palette (⌘K)", changes: ["One\nTwo", "  "], other: 1, constraints: [3] }, NOW);
    expect(problems).toEqual(["other", "constraints"]);
    expect([card.approved, card.state, card.goal, card.changes]).toEqual(["", AWAITING, "Add a command palette (⌘K)", ["One Two"]]);
    const before = card.binding();
    card.target = { ...target, pid: 4243 };
    expect(card.binding()).not.toBe(before);
  });

  it("leaves a card on its way alone", () => {
    const card = ready();
    card.approved = card.binding();
    card.state = SENDING;
    edit(card, { goal: "Changed" }, NOW);
    expect([card.state, card.approved]).toEqual([SENDING, card.approved]);
    card.state = DELIVERED;
    check(card, NOW);
    expect(card.state).toBe(DELIVERED);
  });

  it("follows a chain's text, dependencies and sessions, not the answers attached later", () => {
    const first = ready();
    const second = ready();
    first.step = 1;
    second.step = 2;
    second.after = first.id;
    const rev = chainRevision([second, first]);
    expect(rev).toHaveLength(16);
    attach(second, "An answer", "Codex");
    expect(chainRevision([first, second])).toBe(rev);
    second.constraints = ["New"];
    expect(chainRevision([first, second])).not.toBe(rev);
    second.constraints = [];
    second.target = { ...target, tty: "ttys003" };
    expect(chainRevision([first, second])).not.toBe(rev);
  });
});

describe("what a card waits for", () => {
  it("says what is missing", () => {
    const card = newCard(ids.next(), "terminall", "");
    check(card, NOW);
    expect([card.state, card.note]).toEqual([NEEDS_INPUT, "Write the goal."]);
    card.goal = "Do it";
    check(card, NOW);
    expect(card.note).toBe("Choose the project for “terminall”.");
    card.root = "/code/terminall";
    check(card, NOW);
    expect(card.note).toBe("Choose the project for “terminall”.");    // a card that needs a session keeps its note
    card.note = "";
    check(card, NOW);
    expect(card.note).toBe("Choose a session.");
    card.target = { ...target, linked: false };
    check(card, NOW);
    expect([card.state, card.note]).toEqual([AWAITING, "This session has no transcript yet; terminALL looks for the prompt in it after sending."]);
    card.target = backgroundTarget("codex", "/code/terminall");
    check(card, NOW);
    expect(card.note).toMatch(/^No window: terminALL starts Codex in the background in terminall/);
    card.targetLost = "terminall-7 has closed — choose another session.";
    check(card, NOW);
    expect([card.state, card.note]).toEqual([NEEDS_INPUT, card.targetLost]);
  });

  it("keeps a later step waiting until the earlier step's answer is attached", () => {
    const card = ready();
    card.step = 2;
    card.after = "card-0";
    check(card, NOW);
    expect([card.state, card.note]).toEqual([WAITING, "Step 2 is sent after step 1 has answered: its answer is attached here."]);
    attach(card, "Done.", "Codex");
    check(card, NOW);
    expect(card.state).toBe(AWAITING);
  });

  it("keeps the last thirty log entries", () => {
    const card = ready();
    for (let i = 0; i < 40; i++) card.setState(AWAITING, `n${i}`, NOW + i);
    expect(card.log).toHaveLength(30);
    expect(card.log[29]).toEqual([NOW + 39, AWAITING, "n39"]);
  });

  it("labels its session", () => {
    expect(targetLabel(target)).toBe("Claude · terminall-7 (ttys001)");
    expect(targetLabel(backgroundTarget("codex", "/x"))).toBe("Codex · in the background (no window)");
  });
});

describe("finding the prompt in the session's record", () => {
  const sent = (): Card => {
    const card = ready();
    card.sentText = "Do  it";
    card.sentFloor = NOW;
    return card;
  };

  it("finds the one new copy of the prompt", () => {
    const card = sent();
    expect(findPrompt(card, [{ ts: NOW - 5, role: "user", text: "Do it" }, { ts: NOW + 1, role: "assistant", text: "Do it" },
      { ts: NOW + 2, role: "user", text: " Do it " }])).toEqual({ index: 2, ambiguous: false });
  });

  it("doesn't take the same text typed earlier by hand for delivery", () => {
    const card = sent();
    card.sentBefore = [NOW - 0.5];
    expect(findPrompt(card, [{ ts: NOW - 0.5, role: "user", text: "Do it" }])).toEqual({ index: null, ambiguous: false });
  });

  it("calls two new copies ambiguous", () => {
    const card = sent();
    expect(findPrompt(card, [{ ts: NOW + 1, role: "user", text: "Do it" }, { ts: NOW + 2, role: "user", text: "Do it" }]))
      .toEqual({ index: null, ambiguous: true });
  });
});

describe("card ids", () => {
  it("come after the restored ones", () => {
    ids.passing([{ id: "card-7" }, { id: "card-x" }, { id: "other-3" }]);
    expect(ids.next()).toBe("card-8");
    ids.passing([{ id: "card-2" }]);
    expect(ids.next()).toBe("card-9");
  });
});
