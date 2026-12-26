// Agents (missions.ts): how one is checked when created, what the supervisor is told it is, and how it is saved
// and restored.
import { describe, expect, it } from "vitest";
import {
  ASK_EACH, fromJson, Mission, missionCodec, MissionIds, NEEDS_YOU, newMission, ON_ITS_OWN, PLANNING, restored, ROUNDS, STOPPED, toJson,
} from "./missions";
import { envelope, NOTE, TERMINALL, SUPERVISOR } from "./protocol";
import { builtin, check, CUSTOM, PM_INSTRUCTIONS } from "./types";
import { PYTHON, REVIEWER } from "./typesReference";
import { AgentTypes } from "./typesStore";

const ROOT = "/p/terminall";
const KNOWN = new Map([[ROOT, "terminall"], ["/p/mobile-app", "mobile-app"]]);
const FORM = { name: "Palette", role: "A careful engineer", goal: "Ship a command palette in terminall",
  criteria: "The palette opens with ⌘K\nTests pass", constraints: ["Don't touch the TUI"], agents: ["claude"],
  mode: "ask", rounds: 3, projects: [ROOT] };

const create = (data: unknown, ids = new MissionIds(), known: ReadonlyMap<string, string> = KNOWN) =>
  newMission(data, known, 1700000000, ids);

describe("a new agent", () => {
  it("needs a complete form", () => {
    for (const [change, problem] of [[{ name: "" }, "name"], [{ goal: " " }, "goal"], [{ criteria: "" }, "success criterion"],
      [{ projects: ["/not/open"] }, "open project"], [{ agents: ["gpt"] }, "workers"]] as const) {
      expect(create({ ...FORM, ...change }).problem).toContain(problem);
    }
    expect(create("nope").problem).toBe("The form didn't arrive — try again.");
    expect(create({ ...FORM, projects: [ROOT, "/p/other"] }, new MissionIds(), new Map([[ROOT, "app"], ["/p/other", "App"]])).problem)
      .toBe("Two of the chosen projects have the same name — choose only one of them.");
  });

  it("is made from the form as Python makes it, and its definition is what Python tells the supervisor", () => {
    const form = { name: "Palette  Ünïcode", role: "A careful engineer", goal: "Ship a command palette in terminall",
      criteria: "The palette opens with ⌘K\nTests pass\n\n", constraints: ["Don't touch the TUI", 3, "  "],
      agents: ["codex", "claude", "gpt"], mode: "auto", rounds: 99, projects: ["/p/a", "/p/a", "/p/x"],
      instructions: "  You are X.  \r\n  Be brief.   \n\n" };
    const { mission: m } = newMission(form, new Map([["/p/a", "a"], ["/p/b", "b"]]), 1700000000.5, new MissionIds());
    m!.slots = { reviewer: { sid: "s1", name: "Rev session", root: "/p/a" } };
    expect(toJson(m!)).toEqual(PYTHON.form);
    expect(Object.keys(toJson(m!))).toEqual(Object.keys(PYTHON.form));      // Python's fields, in Python's order
    expect(m!.definition()).toEqual(PYTHON.formDefinition);
  });

  it("of a product manager works in one project on one branch, through its sub-agents", () => {
    const ids = new MissionIds();
    ids.next();
    const pm = builtin("product-manager");
    const { mission: m } = newMission({ name: "Command palette!", goal: "g", projects: ["/p/a"], criteria: [] },
      new Map([["/p/a", "a"]]), 5, ids, pm);
    m!.planCut = 120;
    expect(toJson(m!)).toEqual(PYTHON.pm);
    expect(m!.definition()).toEqual(PYTHON.pmDefinition);
    expect(m!.instructions).toBe(PM_INSTRUCTIONS);
    expect(newMission({ ...FORM, projects: [ROOT, "/p/mobile-app"] }, KNOWN, 5, ids, pm).problem)
      .toBe("A product manager works in one project — choose only one.");
  });

  it("of your own type starts with its checks, instructions and branch", () => {
    const ids = new MissionIds();
    ids.next();
    ids.next();
    const types = new AgentTypes(null);
    const { type: t } = types.put(REVIEWER);
    const { mission: m } = newMission({ name: "Tidy", goal: "g", projects: ["/p/a"], criteria: [], agents: [] },
      new Map([["/p/a", "a"]]), 5, ids, t);
    m!.slots = { reviewer: { sid: "s1", name: "Rev session", root: "/p/a" } };
    expect(toJson(m!)).toEqual(PYTHON.mine);
    expect(m!.definition()).toEqual(PYTHON.mineDefinition);
    expect(m!.criteria).toEqual(REVIEWER.checks);
    expect(m!.instructions.startsWith("You are a code-quality lead")).toBe(true);
    expect(m!.branch).toBe("");                     // the supervisor names it in its first decision
  });

  it("keeps its own copy of its type: changing or deleting the type never changes it", () => {
    const types = new AgentTypes(null);
    const { type: t } = types.put(REVIEWER);
    const { mission: m } = newMission({ name: "Tidy", goal: "Tidy", criteria: [], agents: [], projects: [ROOT] }, KNOWN, 5,
      new MissionIds(), t);
    types.put({ ...REVIEWER, id: t!.id, name: "Renamed", sub_agents: [{ label: "Solo", worker: "claude" }] });
    expect(m!.type().name).toBe("Reviewer and fixer");
    expect(m!.type().subAgents.map((s) => s.id)).toEqual(["reviewer", "fixer"]);
    types.delete(t!.id);
    const back = restored(fromJson(JSON.parse(JSON.stringify(toJson(m!))))!);
    expect(back.autoName).toBe(false);
    expect(fromJson({ ...toJson(m!), auto_name: true })!.definition().name).toBe("to name");     // it still names itself after a restart
    expect(back.type().name).toBe("Reviewer and fixer");                 // its type is in its own copy
    expect(back.paused).toBe(true);
    expect(m!.type()).toBe(m!.type());                                   // read once, while the copy is the same
  });

  it("takes rounds within the limits, and a mode it knows", () => {
    expect(create({ ...FORM, rounds: 0 }).mission!.rounds).toBe(1);
    expect(create({ ...FORM, rounds: true }).mission!.rounds).toBe(ROUNDS);
    expect(create({ ...FORM, mode: "yolo" }).mission!.mode).toBe(ASK_EACH);
    expect(create({ ...FORM, mode: ON_ITS_OWN }).mission!.mode).toBe(ON_ITS_OWN);
    expect(create({ ...FORM, name: "!!!" }).mission!.branch).toBe("");    // only a type with one branch names one
  });
});

describe("an agent with Grok", () => {
  it("takes Grok when it is chosen, and keeps Claude Code and Codex as they were", () => {
    const { mission: m, problem } = create({ ...FORM, agents: ["grok", "claude", "gpt"] });
    expect(problem).toBe("");
    expect(m!.agents).toEqual(["claude", "grok"]);
    expect(create({ ...FORM, agents: ["codex", "claude"] }).mission!.agents).toEqual(["claude", "codex"]);
    expect(create({ ...FORM, agents: ["grok"] }).mission!.agents).toEqual(["grok"]);
  });

  it("comes back from its saved JSON with Grok among its workers", () => {
    const { mission: m } = create({ ...FORM, agents: ["grok", "codex"] });
    const back = fromJson(JSON.parse(JSON.stringify(toJson(m!))))!;
    expect(back.agents).toEqual(["codex", "grok"]);
    expect(toJson(back)).toEqual(toJson(m!));
    expect(fromJson({ id: "agent-9", goal: "g", agents: ["grok", "gpt", "claude"] })!.agents).toEqual(["grok", "claude"]);
  });
});

describe("a saved agent", () => {
  it("comes back as it was saved, unknown fields ignored", () => {
    const { mission: m } = create(FORM);
    m!.add(envelope(NOTE, TERMINALL, SUPERVISOR, 1, { text: "hi" }, 5));
    m!.planRound = 2;
    const back = fromJson({ ...JSON.parse(JSON.stringify(toJson(m!))), extra: 1 })!;
    expect(toJson(back)).toEqual(toJson(m!));
  });

  it("that can't be read is left out, and a field of the wrong kind gets its default", () => {
    expect(fromJson({ id: 3 })).toBeNull();
    expect(fromJson({ id: "agent-1" })).toBeNull();
    const m = fromJson(JSON.parse(JSON.stringify({ id: "agent-4", goal: "g", state: "weird", rounds: true,
      messages: [{ type: "x" }], created: 7, paused: 1, projects: [{ name: "a", root: "/a" }, { name: 1 }],
      agents: ["codex", "gpt"], slots: { a: { sid: "s" }, b: { name: "x" } } }).replace('"b":', '"__proto__":')))!;
    expect([m.id, m.state, m.rounds, m.messages, m.created, m.paused]).toEqual(["agent-4", NEEDS_YOU, ROUNDS, [], 7, false]);
    expect([m.projects, m.agents, Object.keys(m.slots)]).toEqual([[{ name: "a", root: "/a" }], ["codex"], ["a"]]);
    expect(Object.getPrototypeOf(m.slots)).toBe(Object.prototype);
  });

  it("that was under way comes back paused; one that was over doesn't", () => {
    const m = restored(new Mission({ id: "agent-1", name: "n", role: "", goal: "g", state: PLANNING }));
    expect(m.paused).toBe(true);
    expect(m.note).toBe("terminALL restarted while this agent was under way. Check its last step, then resume it.");
    const over = restored(new Mission({ id: "agent-2", name: "n", role: "", goal: "g", state: STOPPED, note: "Stopped." }));
    expect([over.paused, over.note]).toEqual([false, "Stopped."]);
  });

  it("is followed by new agents with ids after it", () => {
    const ids = new MissionIds();
    ids.bumpPast([new Mission({ id: "agent-7", name: "", role: "", goal: "g" }), new Mission({ id: "odd", name: "", role: "", goal: "" })]);
    expect(create(FORM, ids).mission!.id).toBe("agent-8");
    ids.bumpPast([new Mission({ id: "agent-2", name: "", role: "", goal: "g" })]);
    expect(ids.next()).toBe("agent-9");
  });

  it("is kept by the inbox through its codec", () => {
    const ids = new MissionIds();
    const codec = missionCodec(ids);
    const { mission: m } = create(FORM, ids);
    m!.card = "c7";
    const back = codec.restored(codec.fromJson(JSON.parse(JSON.stringify(codec.toJson(m!))))!);
    codec.bumpIds([back]);
    expect([codec.keep, codec.cardsOf(back)[0], back.paused, ids.next()]).toEqual([20, "c7", true, "agent-2"]);
  });

  it("finds a project's folder whatever its case", () => {
    const { mission: m } = create(FORM);
    expect([m!.rootOf("TERMINALL"), m!.rootOf("other")]).toEqual([ROOT, ""]);
    expect(m!.projectNames()).toEqual(["terminall"]);
  });

  it("keeps the newest envelopes of its log", () => {
    const { mission: m } = create(FORM);
    for (let i = 0; i < 205; i++) m!.add(envelope(NOTE, TERMINALL, SUPERVISOR, i, {}, i));
    expect(m!.messages.length).toBe(200);
    expect(m!.messages[0].round).toBe(5);
    expect(check(REVIEWER).type).not.toBeNull();
  });
});

describe("an agent whose plan you approve, saved", () => {
  it("keeps whether its plan was approved, also that none was yet", () => {
    const { mission: m } = newMission({ name: "X", goal: "g", criteria: ["c"], projects: ["/p/a"], agents: ["claude"], mode: "plan" },
      new Map([["/p/a", "a"]]), 5, new MissionIds(), builtin(CUSTOM));
    expect([m!.mode, m!.planApproved, m!.planPending()]).toEqual(["plan", -1, true]);
    const back = fromJson(JSON.parse(JSON.stringify(toJson(m!))))!;
    expect([back.planApproved, back.planPending(), back.autoNow()]).toEqual([-1, true, false]);
    m!.planApproved = 0;
    expect(fromJson(JSON.parse(JSON.stringify(toJson(m!))))!.autoNow()).toBe(true);
  });
});
