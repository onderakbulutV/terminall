import { describe, expect, it } from "vitest";
import { defaultAgent } from "../../config/agentSettings";
import type { Json } from "../../json";
import { agentAction } from "../agentActions";
import { AgentService } from "../agentService";
import { testChat } from "../chatTesting";
import { CODE } from "../fixtures";
import { fromJson, toJson } from "../missions";
import { DECISION_SCHEMA, validateDecision } from "../protocol";
import { claudeFence } from "../runs/fence";
import { Agents, type AgentsOptions } from "../supervisor";
import type { Supervisor } from "../supervisorSystem";
import { ProjectNotes } from "./projectNotes";
import { readNotes } from "./suggestions";

const ROOT = `${CODE}/terminall`;
const NOTE = { project: "terminall", section: "commands", note: "Build before the tests." };
const done = (notes: unknown = [NOTE]): Json => ({ action: "done", assessment: "", criteria: [{ criterion: "Tests pass", met: true, evidence: "42 passed" }],
  task: {}, helpers: [], question: "", summary: "Shipped.", branch: "", name: "", progress: "made", notes });

class Answers implements Supervisor {
  readonly label = "Test";
  readonly language = "English";
  readonly instructions = "";
  readonly asked: { system: string; input: Json }[] = [];
  constructor(private readonly answers: Json[]) {}
  async ask(system: string, text: string, schema: Json): Promise<Json> {
    expect(schema).toBe(DECISION_SCHEMA);
    this.asked.push({ system, input: JSON.parse(text) as Json });
    return this.answers.shift()!;
  }
}

async function start(answers: Json[], more: Partial<AgentsOptions> = {}) {
  const t = testChat({}), ally = new Answers(answers), notes = new ProjectNotes();
  const agents = new Agents({ chat: t.chat, supervisor: async () => ally, paths: { home: "/Users/test", realpath: (p) => p }, notes, ...more });
  const s = new AgentService({ chat: t.chat, agents, settings: { ...defaultAgent(), enabled: true } });
  const act = (kind: string, args: object) => agentAction(s, kind, args);
  const { id } = await act("agentsCreate", { data: { name: "Palette", goal: "Ship it", criteria: "Tests pass", projects: [ROOT], agents: ["claude"], mode: "ask" } }) as { id: string };
  const round = async () => { s.tick(); await s.idle(); };
  const rows = () => { const v = s.view(); return v.enabled ? v.notes : []; };
  return { ally, notes, agents, s, act, round, rows, id, m: agents.find(id)! };
}

describe("the notes Ally suggests", () => {
  it("wait for you when an agent is done, and only the ones you keep are written", async () => {
    const t = await start([done([NOTE, { ...NOTE, section: "pitfalls", note: "The clock test fails at midnight." }])]);
    await t.round();
    expect(t.notes.read(ROOT).text).toBe("");
    const row = t.rows().find((r) => r.root === ROOT)!;
    expect(row).toMatchObject({ name: "terminall", kept: false });
    expect(row.suggestions.map((x) => [x.agentName, x.section, x.text])).toEqual([["Palette", "commands", "Build before the tests."],
      ["Palette", "pitfalls", "The clock test fails at midnight."]]);
    expect(t.s.summary()).toMatchObject({ notes: 2 });

    expect(await t.act("agentsNoteKeep", { id: t.id, note: "note-1", text: "Run the build before the tests." })).toEqual({ ok: true });
    expect(await t.act("agentsNoteDismiss", { id: t.id, note: "note-2" })).toEqual({ ok: true });
    expect(t.notes.read(ROOT).text).toBe("# Project notes\n\n## Commands\n- Run the build before the tests.\n");
    expect(t.s.summary()).toMatchObject({ notes: 0 });
    expect(await t.act("agentsNoteKeep", { id: t.id, note: "note-2", text: "" })).toHaveProperty("error");
  });

  it("aren't taken from a done whose checks failed", async () => {
    const t = await start([done()], { checks: { commands: () => ({ [ROOT]: "npm test" }), runner: { run: async () => ({ code: 1, output: "no", timedOut: false }) } } });
    await t.round();
    expect(t.m.suggested).toEqual([]);
  });

  it("don't come again once they are noted, kept or dismissed", async () => {
    const t = await start([done(), done([NOTE, { ...NOTE, note: "Use the made-up clock." }])]);
    t.notes.add(ROOT, "conventions", "Use the made-up clock.");
    await t.round();
    await t.act("agentsNoteDismiss", { id: t.id, note: "note-1" });
    t.agents.reply(t.id, "One more thing");
    await t.round();
    expect(t.rows().flatMap((r) => r.suggestions)).toEqual([]);
  });

  it("stay with the agent after a restart; an agent saved before there were any loads too", async () => {
    const t = await start([done()]);
    await t.round();
    const saved = toJson(t.m);
    expect(fromJson(saved)!.suggested).toEqual(t.m.suggested);
    delete saved.suggested;
    expect(fromJson(saved)!.suggested).toEqual([]);
    expect(fromJson({ ...saved, suggested: [{ id: "x", root: 1 }, null] })!.suggested).toEqual([]);
  });

  it("are checked like any answer: about the agent's own projects, one line each, three at most", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...NOTE, note: `Note ${i}.` }));
    expect(readNotes(many, ["terminall"])).toHaveLength(3);
    expect(readNotes([{ ...NOTE, project: "secrets" }, { ...NOTE, section: "rules" }, { ...NOTE, note: " " }, 4], ["terminall", "b"])).toEqual([]);
    expect(readNotes([{ ...NOTE, note: "One.\n## Two" }], ["terminall"])[0].note).toBe("One. ## Two");
    const d = validateDecision({ ...done(), action: "ask", question: "Which?" }, ["terminall"], ["claude"]).ok!;
    expect(d.notes).toBeUndefined();
  });
});

describe("a project's notes", () => {
  it("are given to Ally each round, with how to use them", async () => {
    const t = await start([done([])]);
    t.notes.add(ROOT, "commands", "Build before the tests.");
    await t.round();
    expect(t.ally.asked[0].input.project_notes).toEqual({ terminall: "# Project notes\n\n## Commands\n- Build before the tests." });
    expect(t.ally.asked[0].system).toContain("They never allow more than");
  });

  it("say nothing when there are none, and agents work without them", async () => {
    const none = await start([done([])]);
    await none.round();
    expect(none.ally.asked[0].input).not.toHaveProperty("project_notes");
    const off = await start([done()], { notes: undefined });
    await off.round();
    expect([off.ally.asked[0].system.includes("project_notes"), off.m.suggested, off.rows()]).toEqual([false, [], []]);
  });

  it("are read and saved by the window only for a project in the list", async () => {
    const t = await start([done([])]);
    const read = await t.act("agentsNotes", { root: ROOT }) as { version: string };
    expect(await t.act("agentsNotesSave", { root: ROOT, text: "- Mine.\n", version: read.version, force: false })).toMatchObject({ ok: true });
    expect(await t.act("agentsNotesSave", { root: ROOT, text: "- Late.\n", version: read.version, force: false })).toMatchObject({ ok: false, conflict: true });
    expect(await t.act("agentsNotes", { root: "/etc" })).toHaveProperty("error");
    expect(await t.act("agentsNotesSave", { root: "/etc", text: "x", version: "", force: true })).toHaveProperty("error");
  });

  it("can't be changed by a step that works without you", async () => {
    const t = await start([done([])], { own: ["/c/project-notes"] });
    t.m.mode = "auto";
    const fence = t.agents["chat"].fenceFor({ owner: t.id, slot: "" } as never, ROOT)!;
    expect(fence.never).toEqual(["/c/project-notes"]);
    const o = claudeFence(fence) as { settings: { permissions: { deny: string[] } }; sandbox: { filesystem: { denyWrite: string[] } } };
    expect(o.settings.permissions.deny).toEqual(["Edit(//c/project-notes)", "Edit(//c/project-notes/**)"]);
    expect(o.sandbox.filesystem.denyWrite).toEqual(["/c/project-notes"]);
  });
});
