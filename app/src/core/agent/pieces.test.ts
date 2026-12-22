import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepo, g, realTempDir } from "../git/testRepo";
import type { Json } from "../json";
import { cardFromJson, cardToJson } from "./cardJson";
import { realGit } from "./chatWorld";
import { FakeGit, Runs, testChat } from "./chatTesting";
import { ASKING, RUNNING, SENDING } from "./drafts";
import { CODE, FakeWorld } from "./fixtures";
import { restored as restoredCard } from "./inbox";
import { fromJson, NEEDS_YOU, PLANNING, restored, STEP, STOPPED, toJson, type Mission } from "./missions";
import { FAILED, MAKING, OUTSIDE, READY, WORKING } from "./pieceState";
import { pieceTrees, type PieceTree, type PieceTrees } from "./pieceTrees";
import { PortBlocks } from "./portBlocks";
import { DECISION_SCHEMA, GROUP_DECISION_SCHEMA, REPORT_CLOSE, REPORT_OPEN } from "./protocol";
import { approval, finished, type FakeRun } from "./runs";
import { fitsSchema } from "./schemaCheck";
import { Agents, type AgentsOptions } from "./supervisor";
import { SIDE_BY_SIDE, type Supervisor } from "./supervisorSystem";
import { AgentTypes } from "./typesStore";

const TERMINALL = `${CODE}/terminall`;
const TEAM = { name: "Two builders", description: "", instructions: "You have it built.",
  sub_agents: [{ label: "Api", worker: "claude", instructions: "Builds the API" }, { label: "Ui", worker: "codex", instructions: "Builds the page" },
    { label: "Reviewer", worker: "codex", instructions: "Reviews", read_only: true }],
  checks: ["Tests pass"], max_steps: 6, one_project: true, one_branch: false };

const EMPTY = { project: "", agent: "any", slot: "", goal: "", changes: [], constraints: [], acceptance: [], model: "", model_reason: "" };
const decision = (action: string, over: Json = {}): Json => ({ action, assessment: "", criteria: [], task: EMPTY, helpers: [], question: "",
  summary: "", branch: "", progress: "made", steps: [], ...over });
const step = (id: string, writes: string[], over: Json = {}): Json => ({ ...EMPTY, project: "terminall", agent: "any", slot: id, goal: `Build the ${id}`,
  id, writes, after: [], read_only: false, ...over });
const both = (): Json => decision("send", { steps: [step("api", ["src/api"]), step("ui", ["src/ui"])] });
const report = (summary: string): string =>
  `${REPORT_OPEN}${JSON.stringify({ status: "done", summary, changes: [], checks: [], questions: [] })}${REPORT_CLOSE}`;

/** Answers with the decisions a test gives it, and keeps what it was asked with. */
class Deciding implements Supervisor {
  readonly label = "Test supervisor";
  readonly language = "English";
  readonly instructions = "";
  asked: { system: string; text: string; schema: Json }[] = [];

  constructor(private readonly decisions: Json[]) {}

  async ask(system: string, text: string, schema: Json): Promise<Json> {
    this.asked.push({ system, text, schema });
    return this.decisions.shift()!;
  }
}

/** Worktrees that are only names. */
class FakeTrees implements PieceTrees {
  problem = "";
  fails = "";
  made: string[] = [];
  dropped: string[] = [];
  hold: Promise<void> | null = null;

  start = async (): ReturnType<PieceTrees["start"]> => (this.problem ? { base: "", problem: this.problem } : { base: "c0", problem: "" });
  make = async (_root: string, base: string, name: string): Promise<PieceTree> => {
    await this.hold;
    if (this.fails && name.endsWith(this.fails)) throw new Error("disk full");
    this.made.push(name);
    return { path: `/pieces/${name}`, branch: `terminall/${name}`, base };
  };
  dropUnchanged = async (_root: string, tree: PieceTree): Promise<boolean> => {
    this.dropped.push(tree.path);
    return true;
  };
}

interface Options {
  on?: boolean;
  mode?: string;
  more?: Partial<AgentsOptions>;
}

async function setup(decisions: Json[], { on = true, mode = "auto", more = {} }: Options = {}) {
  const runs = new Runs();
  const git = new FakeGit();
  const trees = new FakeTrees();
  const types = new AgentTypes(null);
  const { type } = types.put(TEAM);
  const sup = new Deciding(decisions);
  const t = testChat({ runner: runs.runner, git });
  const ports = new PortBlocks(async () => true);
  const agents = new Agents({ chat: t.chat, supervisor: async () => sup, paths: { home: "/home/test", realpath: (p) => p }, types,
    sideBySide: { trees, ports, on: () => on }, ...more });
  const made = await agents.create({ name: "Export", goal: "Export orders", kind: type!.id, projects: [TERMINALL], mode, rounds: 5 });
  const m = agents.find((made as { id: string }).id)!;
  return { ...t, agents, m, runs, git, trees, sup, ports };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const settle = () => new Promise((r) => setTimeout(r, 0));

/** One refresh, with everything it starts. */
async function refresh({ agents, chat }: Pick<Setup, "agents" | "chat">): Promise<void> {
  const { think, send } = agents.tick();
  for (const call of think) await agents.think(...call);
  for (const card of send) await chat.send(card);
  await agents.pieces.settled();
  await settle();
}

const notes = (m: Mission): string[] => m.messages.filter((x) => x.type === "note").map((x) => String(x.body.text));
const states = (m: Mission): string[] => m.pieces.map((p) => p.state);

/** The files a run says it left changed in its folder. */
function changed(git: FakeGit, run: FakeRun, ...paths: string[]): void {
  git.snaps.set(run.root, { top: run.root, head: "c0", branch: "b", dirty: Object.fromEntries(paths.map((p) => [p, "?? x"])), partial: false });
}

/** Both steps running, each folder clean when it started. */
async function running(options: Options = {}, decisions: Json[] = [both(), decision("ask", { question: "Merge it?" })]) {
  const t = await setup(decisions, options);
  for (const id of ["api", "ui"]) {
    const root = `/pieces/${t.m.id}-r1-${id}`;
    t.git.snaps.set(root, { top: root, head: "c0", branch: "b", dirty: {}, partial: false });
  }
  await refresh(t);
  await refresh(t);
  const [api, ui] = t.runs.made;
  return { ...t, api, ui };
}

describe("a decision with steps that run side by side", () => {
  it("is only asked for, and only read, when they are on and the agent works on its own", async () => {
    for (const options of [{ on: false }, { mode: "ask" }]) {
      const t = await setup([{ ...both(), task: { ...EMPTY, project: "terminall", slot: "api", goal: "Alone" } }], options);
      await refresh(t);
      expect(t.sup.asked[0].schema).toBe(DECISION_SCHEMA);
      expect(t.sup.asked[0].system).not.toContain(SIDE_BY_SIDE);
      expect([t.m.pieces, t.chat.find(t.m.card)!.goal]).toEqual([[], "Alone"]);
    }
    const t = await setup([both()]);
    await refresh(t);
    expect(t.sup.asked[0].schema).toBe(GROUP_DECISION_SCHEMA);
    expect(t.sup.asked[0].system).toContain(SIDE_BY_SIDE);
    expect(fitsSchema(both(), GROUP_DECISION_SCHEMA)).toBe(true);
    expect(fitsSchema(both(), DECISION_SCHEMA)).toBe(false);
  });

  it("is refused, and asked for once more, when its steps would write the same files", async () => {
    const t = await setup([decision("send", { steps: [step("api", ["src"]), step("ui", ["src/ui"])] }), both()]);
    await refresh(t);
    expect(t.sup.asked[1].text).toContain("api and ui would both write src/ui");
    expect(states(t.m)).toEqual([WORKING, WORKING]);
  });

  it("sends one step that changes files as an ordinary step, and leaves the ones that wait for the next decision", async () => {
    const t = await setup([decision("send", { steps: [step("api", ["src/types.ts"]), step("ui", ["src/ui"], { after: ["api"] })] })]);
    await refresh(t);
    expect([t.m.pieces, t.chat.find(t.m.card)!.slot]).toEqual([[], "api"]);
    expect(notes(t.m).at(-1)).toBe("Not sent in round 1: ui waits for api. Send what is left in a later round.");
  });

  it("sends the first step alone when they can't run side by side now", async () => {
    const dirty = await setup([both()]);
    dirty.trees.problem = "the project has uncommitted changes";
    await refresh(dirty);
    expect([dirty.m.pieces, dirty.chat.find(dirty.m.card)!.goal, dirty.chat.find(dirty.m.card)!.workdir]).toEqual([[], "Build the api", ""]);
    expect(notes(dirty.m).at(-1)).toContain("ui, because the project has uncommitted changes.");

    const near = await setup([both()]);
    near.chat.usage.record({ provider: "codex", window: "5h", usedPercent: 85, resetsAt: near.world.now + 600, status: "warning" }, near.world.now);
    await refresh(near);
    expect(notes(near.m).at(-1)).toContain("ui, because Codex's plan window is nearly used up");

    const cut = await setup([both()]);
    cut.m.planCut = 10;                                     // then every step waits for you, also with auto mode on
    await refresh(cut);
    expect([cut.m.pieces, cut.chat.find(cut.m.card)!.goal]).toEqual([[], "Build the api"]);
    expect(notes(cut.m).at(-1)).toContain("ui, because the plan didn't fit");
  });
});

describe("steps that run side by side", () => {
  it("work each in a worktree of its own, with its files, ports and no order to commit", async () => {
    const { m, chat, api, ui, git, agents, sup } = await running();
    expect([api.agent, api.root, ui.agent, ui.root]).toEqual(["claude", `/pieces/${m.id}-r1-api`, "codex", `/pieces/${m.id}-r1-ui`]);
    expect([api.env, ui.env]).toEqual([{ TERMINALL_PORT: "42000", TERMINALL_PORT_LAST: "42009" }, { TERMINALL_PORT: "42010", TERMINALL_PORT_LAST: "42019" }]);
    expect(api.prompt).toContain("Change only these files and folders: src/api.");
    expect(api.prompt).toContain(`on the local branch terminall/${m.id}-r1-api`);
    expect(api.prompt).toContain("don't commit");
    expect(api.prompt).toContain("from 42000 to 42009");
    expect(api.prompt).not.toContain("switch to it");
    expect([m.state, m.round, m.card]).toEqual([STEP, 1, ""]);
    await refresh({ agents, chat });
    expect(m.note).toBe("Round 1: 2 of 2 steps still at work.");

    changed(git, api, "src/api/orders.ts");
    api.emit(finished(true, report("Built the API")));
    await settle();
    await refresh({ agents, chat });
    expect([m.state, m.note, sup.asked.length]).toEqual([STEP, "Round 1: 1 of 2 steps still at work.", 1]);   // the other one goes on
    changed(git, ui, "src/ui/page.tsx");
    ui.emit(finished(true, report("Built the page")));
    await settle();
    await refresh({ agents, chat });
    expect([m.state, states(m)]).toEqual([PLANNING, [READY, READY]]);
    const reports = m.messages.filter((x) => x.type === "report").map((x) => [x.body.step, x.body.summary, x.body.slot]);
    expect(reports).toEqual([["api", "Built the API", "api"], ["ui", "Built the page", "ui"]]);
    expect(notes(m).at(-1)).toContain(`api: it changed only its own files. Its work is uncommitted in a worktree of its own, on terminall/${m.id}-r1-api.`);
    expect(notes(m).at(-1)).toContain("None of this work is in the project's branch yet.");
    await refresh({ agents, chat });
    expect(sup.asked.length).toBe(2);
    expect(sup.asked[1].text).not.toContain("/pieces/");                          // no folder paths for the supervisor
    expect(m.resumes).toEqual({});                                                // a later step doesn't go on in a worktree's session
  });

  it("have their work left out when it reaches files they didn't name", async () => {
    const { m, chat, api, ui, git, agents, trees } = await running();
    changed(git, api, "src/api/orders.ts", "src/ui/menu.tsx", "package.json");
    api.emit(finished(true, report("Done")));
    git.fail = false;
    changed(git, ui);
    ui.emit(finished(true, report("Nothing to do")));
    await settle();
    await refresh({ agents, chat });
    expect(states(m)).toEqual([OUTSIDE, READY]);
    expect(m.pieces[0]).toMatchObject({ outside: ["package.json", "src/ui/menu.tsx"], path: api.root });
    expect(notes(m).at(-1)).toContain("api: It changed files it didn't name: package.json, src/ui/menu.tsx. Its work can't be used as it is.");
    expect(notes(m).at(-1)).toContain("ui: it changed no files.");
    expect(trees.dropped).toEqual([ui.root]);                                     // only the one with nothing in it goes
    expect(m.messages.find((x) => x.body.step === "api" && x.type === "report")!.body.outside).toEqual(["package.json", "src/ui/menu.tsx"]);
  });

  it("aren't trusted when git can't say what they changed", async () => {
    const { m, chat, api, git, agents, trees } = await running();
    git.fail = true;
    api.emit(finished(true, report("Done")));
    await settle();
    await refresh({ agents, chat });
    expect(m.pieces[0]).toMatchObject({ state: OUTSIDE, path: api.root });
    expect(m.pieces[0].note).toContain("git couldn't compare the worktree");
    expect(trees.dropped).toEqual([]);
  });

  it("don't end each other: one that fails waits for the other, then the supervisor hears of both", async () => {
    const { m, chat, api, ui, git, agents } = await running();
    api.emit(finished(false, "", "Claude stopped with an error."));
    await settle();
    await refresh({ agents, chat });
    expect([m.state, states(m), ui.stopped]).toEqual([STEP, [FAILED, WORKING], false]);
    changed(git, ui, "src/ui/page.tsx");
    ui.emit(finished(true, report("Built the page")));
    await settle();
    await refresh({ agents, chat });
    expect([m.state, states(m)]).toEqual([PLANNING, [FAILED, READY]]);
    expect(notes(m).at(-1)).toContain("api: it didn't go through. The background run didn't finish: Claude stopped with an error.");
  });

  it("have what they ask allowed by auto mode inside their own worktree only", async () => {
    const { m, chat, api, ui, agents } = await running();
    api.emit(approval("a1", "file change", "edit a file", `${api.root}/src/api/orders.ts`));
    ui.emit(approval("u1", "file change", "edit a file", `${TERMINALL}/src/ui/page.tsx`));
    agents.tick();
    expect([api.answers, ui.answers]).toEqual([[["a1", true]], []]);
    expect(chat.find(m.pieces[1].card)!.state).toBe(ASKING);
    expect(agents.waiting()).toBe(1);
    agents.tick();
    expect(m.note).toBe("Round 1: 2 of 2 steps still at work, 1 waiting for your answer.");
  });

  it("each keep to the step time limit, and then wait for you", async () => {
    const limits = { agentMinutes: 0, stepMinutes: 10, supervisor: "fake", codexWindows: [] };
    const { m, chat, api, ui, git, agents, world } = await running({ more: { limits: () => limits } });
    world.now += 601;
    await refresh({ agents, chat });
    expect([api.stopped, ui.stopped]).toEqual([true, true]);
    changed(git, ui);
    await refresh({ agents, chat });
    expect([m.state, states(m)]).toEqual([NEEDS_YOU, [FAILED, FAILED]]);
    expect(m.note).toContain("it ran longer than 10 minutes");
    expect(agents.reply(m.id, "Try one at a time")).toEqual({ ok: true });
    expect(m.state).toBe(PLANNING);
  });

  it("take no reply and no words while they work, and all stop with their agent", async () => {
    const { m, chat, api, ui, agents, ports } = await running();
    expect(agents.reply(m.id, "Hurry")).toEqual({ error: expect.stringContaining("still under way") });
    expect(await agents.steer(m.id, "Use tabs")).toEqual({ error: expect.stringContaining("side by side") });
    expect(agents.view()[0]).toMatchObject({ canReply: false, steerable: false, removable: false });
    expect(await agents.stop(m.id)).toEqual({ ok: true });
    expect([api.stopped, ui.stopped, m.state, states(m)]).toEqual([true, true, STOPPED, [FAILED, FAILED]]);
    expect(await ports.take()).toBe(42_000);                                       // their ports are free again
    expect(chat.runs.held.size).toBe(0);
  });

  it("never start when their agent is stopped while the worktrees are made, or before the second one is sent", async () => {
    const t = await setup([both()]);
    let go = () => {};
    t.trees.hold = new Promise<void>((resolve) => { go = resolve; });
    const { think } = t.agents.tick();
    await t.agents.think(...think[0]);
    expect(states(t.m)).toEqual([MAKING, MAKING]);
    const stopping = t.agents.stop(t.m.id);
    go();
    await stopping;
    await t.agents.pieces.settled();
    expect([t.runs.made, t.chat.cards, t.trees.made.length]).toEqual([[], [], t.trees.dropped.length]);

    const u = await setup([both()]);
    await refresh(u);
    const [first, second] = u.agents.tick().send;
    await u.chat.send(first);
    expect([first.state, second.state]).toEqual([RUNNING, SENDING]);
    await u.agents.stop(u.m.id);
    await u.chat.send(second);
    expect(u.runs.made.map((r) => r.stopped)).toEqual([true]);
  });

  it("all go back to the supervisor when one worktree can't be made", async () => {
    const t = await setup([both()]);
    t.trees.fails = "ui";
    await refresh(t);
    expect([t.m.state, states(t.m), t.runs.made]).toEqual([PLANNING, [FAILED, FAILED], []]);
    expect(notes(t.m).at(-1)).toContain("git couldn't make the worktree of step ui: disk full");
    expect(t.trees.dropped).toEqual([`/pieces/${t.m.id}-r1-api`]);
  });

  /** What terminALL finds after a restart: the agent and its cards, as they were saved. */
  function restart({ m, chat }: Setup, sup: Deciding) {
    const cards = chat.cards.map((c) => restoredCard(cardFromJson(JSON.parse(JSON.stringify(cardToJson(c))))!, chat.clock()));
    const back = restored(fromJson(JSON.parse(JSON.stringify(toJson(m))))!);
    const runs = new Runs();
    const trees = new FakeTrees();
    const t = testChat({ runner: runs.runner, git: new FakeGit() });
    t.chat.cards = cards;
    t.chat.missions = [back];
    const agents = new Agents({ chat: t.chat, supervisor: async () => sup, sideBySide: { trees, ports: new PortBlocks(async () => true), on: () => true } });
    return { chat: t.chat, agents, m: back, runs, trees };
  }

  it("that ran when terminALL stopped are told as failed once you resume, with their work kept, and never run again", async () => {
    const before = await running();
    const sup = new Deciding([decision("ask", { question: "Go on?" })]);
    const { m, agents, chat, runs, trees } = restart(before, sup);
    await refresh({ agents, chat });
    expect([m.paused, states(m), sup.asked.length]).toEqual([true, [WORKING, WORKING], 0]);
    agents.pause(m.id, false);
    await refresh({ agents, chat });
    expect([m.state, states(m), runs.made]).toEqual([PLANNING, [FAILED, FAILED], []]);
    expect(notes(m).at(-1)).toContain("api: it didn't go through. terminALL stopped while it ran. Its work is uncommitted in a worktree of its own");
    expect([m.pieces.map((p) => p.path), trees.dropped]).toEqual([before.m.pieces.map((p) => p.path), []]);
  });

  it("that weren't sent yet when terminALL stopped are sent once you resume; those without a worktree never are", async () => {
    const before = await setup([both()]);
    await refresh(before);                                  // their cards are there, not sent
    const { m, agents, chat, runs } = restart(before, new Deciding([]));
    agents.pause(m.id, false);
    await refresh({ agents, chat });
    expect(runs.made.map((r) => r.root)).toEqual(before.m.pieces.map((p) => p.path));

    before.m.pieces = before.m.pieces.map((p) => ({ ...p, state: MAKING, card: "" }));
    const half = restart(before, new Deciding([]));
    half.agents.pause(half.m.id, false);
    await refresh(half);
    expect([half.m.state, states(half.m), half.runs.made]).toEqual([PLANNING, [FAILED, FAILED], []]);
    expect(notes(half.m).at(-1)).toContain("terminALL stopped before this step started.");
  });

  it("keep their ports and worktree while processes they left still run", async () => {
    const { m, chat, api, agents, ports, trees, git } = await running();
    api.left = [4242];
    changed(git, api);
    api.emit(finished(false, "", "It broke.", [4242]));
    await settle();
    await refresh({ agents, chat });
    await refresh({ agents, chat });
    expect([m.pieces[0].ports, trees.dropped]).toEqual([42_000, []]);
    api.left = [];
    chat.runs.releaseEnded();
    await refresh({ agents, chat });
    expect([m.pieces[0].ports, trees.dropped, await ports.take()]).toEqual([0, [api.root], 42_000]);
  });
});

describe("steps side by side in a real repository", () => {
  /** A run that writes files in its folder, then answers. */
  async function work(run: FakeRun, files: Record<string, string>): Promise<void> {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(run.root, path)), { recursive: true });
      writeFileSync(join(run.root, path), text);
    }
    run.emit(finished(true, report("Done")));
    await settle();
  }

  it("leave the project as it was, and each one's work on its own branch", async () => {
    const root = cleanRepo();
    const world = new FakeWorld();
    world.claude.cwd = root;
    const runs = new Runs();
    const sup = new Deciding([decision("send", { steps: [step("one", ["src/one"], { project: "r", slot: "", agent: "claude" }),
      step("two", ["src/two"], { project: "r", slot: "", agent: "codex" })] })]);
    const t = testChat({ world, runner: runs.runner, git: realGit });
    const dir = join(realTempDir(), "agent-pieces");
    const agents = new Agents({ chat: t.chat, supervisor: async () => sup, sideBySide: { trees: pieceTrees(dir, "/home/test"),
      ports: new PortBlocks(async () => true), on: () => true } });
    const made = await agents.create({ name: "Both", goal: "Both", criteria: "Done", projects: [root], agents: ["claude", "codex"], mode: "auto" });
    const m = agents.find((made as { id: string }).id)!;
    await refresh({ agents, chat: t.chat });
    await refresh({ agents, chat: t.chat });
    expect(runs.made.map((r) => r.root)).toEqual([join(dir, `${m.id}-r1-one`), join(dir, `${m.id}-r1-two`)]);
    await work(runs.made[0], { "src/one/a.py": "one = 1\n" });
    await work(runs.made[1], { "src/two/b.py": "two = 2\n", "a.py": "a = 2\n" });
    await refresh({ agents, chat: t.chat });
    expect(m.pieces.map((p) => [p.id, p.state, p.outside])).toEqual([["one", READY, []], ["two", OUTSIDE, ["a.py"]]]);
    expect([g(root, "status", "--porcelain"), g(root, "branch", "--show-current").trim()]).toEqual(["", "main"]);
    expect(existsSync(join(m.pieces[0].path, "src/one/a.py"))).toBe(true);
    expect(existsSync(join(m.pieces[1].path, "src/one/a.py"))).toBe(false);       // neither sees the other's work
  });
});
