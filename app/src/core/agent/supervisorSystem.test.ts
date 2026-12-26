import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { cleanAgent, defaultAgent } from "../config/agentSettings";
import { providerFor, supervisorFor, type ProviderDeps } from "./agentProviders";
import { newMission, MissionIds } from "./missions";
import { listed, providerList } from "./modelTesting";
import { GrokProvider } from "./grokProvider";
import { AGENT_DRAFT_SCHEMA, DECISION_SCHEMA } from "./protocol";
import { ScriptedSupervisor } from "./scriptedSupervisor";
import { slotProblem } from "./supervisorSteps";
import { AUTO_DECIDES, systemFor } from "./supervisorSystem";
import { builtin, CUSTOM, PRODUCT_MANAGER } from "./types";

const DECISION = { action: "ask", assessment: "", criteria: [], task: { project: "", agent: "any", slot: "", goal: "", changes: [],
  constraints: [], acceptance: [], model: "", model_reason: "" }, helpers: [], question: "Which?", summary: "", branch: "", name: "", progress: "made" };

const deps = (demo = false): ProviderDeps => ({
  demo,
  tools: { run: async () => ({ code: 0, out: "", err: "" }) as never, find: () => null, draftsDir: "/tmp/x" },
  claude: { load: async () => { throw new Error("no Claude Code in tests"); }, executable: "", env: {}, draftsDir: "/tmp/x" },
});

describe("the supervisor's instructions", () => {
  it("hold the agent's own instructions, its type's sub-agents, the language and your standing instructions", () => {
    const text = systemFor({ language: "German", instructions: "Keep commits small." }, builtin(PRODUCT_MANAGER), "You are a tester.");
    expect(text).toContain("This agent's instructions, written by the developer:\nYou are a tester.");
    expect(text).toContain("This agent works through these sub-agents");
    expect(text).toContain("German");
    expect(text.endsWith("unless the agent's definition says otherwise:\nKeep commits small.")).toBe(true);
    expect(systemFor({ language: "English", instructions: "" })).toContain(builtin(CUSTOM)!.instructions);
  });

  it("let the agent choose who does each step among the workers that can take one now, with a whole handoff", () => {
    const say = (workers: string[], type = PRODUCT_MANAGER) =>
      systemFor({ language: "English", instructions: "" }, builtin(type), "", true, false, false, workers);
    const both = say(["claude", "codex"]);
    expect(both).toContain('no other: Claude Code ("claude"), Codex ("codex").');
    expect(both).toContain("change a sub-agent's worker only for a reason");
    expect(both).toContain("handoff: the goal, the agreed steps it needs, what is done and in which files");
    expect(both).not.toMatch(/kind of worker is fixed|planner \(Codex\)/);
    expect(say(["claude"])).toContain("Only Claude Code can take steps on this Mac now");
    expect(say(["claude"])).not.toContain("Codex (\"codex\")");
    expect(say(["claude", "codex"], CUSTOM)).not.toContain("You decide who does each step");   // you chose its workers
  });

  it("tell an agent in auto mode to decide by itself, keeping to the rules", () => {
    const sup = { language: "English", instructions: "" };
    expect(systemFor(sup, builtin(PRODUCT_MANAGER), "", true)).toContain(AUTO_DECIDES);
    expect(systemFor(sup, builtin(PRODUCT_MANAGER))).not.toContain(AUTO_DECIDES);
  });
});

describe("who drafts and who supervises", () => {
  it("follows Settings › Supervisor, with Claude Code's model pinned to the setting", async () => {
    const s = { ...defaultAgent(), provider: "claude-code" as const, claude_model: "claude-sonnet-5-5" };
    const p = await providerFor(s, deps());
    expect([p.name, (p as unknown as { model: string }).model]).toEqual(["claude-code", "claude-sonnet-5-5"]);
    expect((await supervisorFor(s, deps()))!.label).toBe("Claude Code (your subscription)");
    expect(defaultAgent().provider).toBe("claude-code");                              // the default supervises
    expect(await supervisorFor({ ...defaultAgent(), provider: "fake" }, deps())).toBeNull();   // the splitter can't
    expect((await providerFor({ ...defaultAgent(), provider: "claude-code" }, deps(true))).name).toBe("fake");   // the demo
    expect(await supervisorFor(s, deps(true))).toBeInstanceOf(ScriptedSupervisor);
  });

  it("lets the supervisor choose among the models the catalog lists now, and among none when step models are off", async () => {
    const s = { ...defaultAgent(), provider: "claude-code" as const };
    const models = { lists: async () => ({ claude: providerList("claude", ["opus", "sonnet"]), codex: providerList("codex", [], "default-only"),
      grok: providerList("grok", [], "unavailable") }) };
    expect((await supervisorFor(s, { ...deps(), models }))!.models).toEqual({ claude: [listed("opus"), listed("sonnet")], codex: [] });
    expect((await supervisorFor({ ...s, step_models: false }, { ...deps(), models }))!.models).toBeNull();
    expect((await supervisorFor(s, deps()))!.models).toBeNull();                      // no catalog: each CLI's default
  });

  it("narrows the supervisor's models to each worker's saved ones, and keeps every listed one to check efforts against", async () => {
    const s = { ...defaultAgent(), provider: "claude-code" as const, claude_models: ["sonnet", "claude-opus-5-5"], grok_models: [] };
    const models = { lists: async () => ({ claude: providerList("claude", ["opus", "sonnet"]), codex: providerList("codex", ["gpt-7-nova"]),
      grok: providerList("grok", ["grok-4", "grok-code-fast-1"]) }) };
    const sup = (await supervisorFor(s, { ...deps(), models }))!;
    expect(sup.models).toEqual({ claude: [listed("sonnet")], codex: [listed("gpt-7-nova")], grok: [listed("grok-4"), listed("grok-code-fast-1")] });
    expect(sup.listed?.claude).toEqual([listed("opus"), listed("sonnet")]);
    const grok = (await supervisorFor({ ...s, provider: "grok", grok_models: ["grok-4"] }, { ...deps(), models }))!;
    expect(grok.label).toBe("Grok (your subscription)");
    expect(grok.models).toEqual({ claude: [listed("sonnet")], codex: [listed("gpt-7-nova")], grok: [listed("grok-4")] });
  });

  it("asks the catalog nothing when step models are off, and leaves each step's effort unchecked", async () => {
    let asked = 0;
    const models = { lists: async () => { asked += 1; throw new Error("the catalog isn't asked"); } };
    const sup = (await supervisorFor({ ...defaultAgent(), provider: "claude-code", step_models: false, step_effort: "max" }, { ...deps(), models }))!;
    expect(asked).toBe(0);
    expect([sup.models, sup.listed, sup.effort]).toEqual([null, null, "max"]);
    await supervisorFor({ ...defaultAgent(), provider: "claude-code" }, { ...deps(), models }).catch(() => null);
    expect(asked).toBe(1);                                                          // on: asked
  });

  it("drafts and supervises with the chosen provider's own model, and passes none for its CLI's default", async () => {
    const asked: Record<string, unknown>[] = [];
    const runs: string[][] = [];
    const answer = { type: "result", subtype: "success", is_error: false, structured_output: { action: "ask", question: "Which?" } };
    const grokRuns: string[][] = [];
    const grokRun = async (args: string[]) => {
      if (args[1] === "--help") return { code: 0, stdout: "--output-format <F>\n--tools <T>\n--disallowed-tools <T>\n--sandbox <P>\n", stderr: "" };
      grokRuns.push(args);
      const reply = args[2].includes('"action"') ? DECISION : { tasks: [], questions: [] };
      return { code: 0, stdout: JSON.stringify({ text: JSON.stringify(reply), stopReason: "EndTurn" }), stderr: "" };
    };
    const d: ProviderDeps = {
      demo: false,
      tools: { find: (name) => `/opt/fake/${name}`, draftsDir: tempDir(), run: async (args) => {
        if (args[0] === "/opt/fake/grok") return grokRun(args);
        runs.push(args);
        writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(answer.structured_output));
        return { code: 0, stdout: "", stderr: "" };
      } },
      claude: { executable: "", env: {}, draftsDir: tempDir(), load: async () => ({ options }) => {
        asked.push(options);
        return (async function* () { yield answer; })();
      } },
    };
    const s = { ...defaultAgent(), claude_model: "opus", codex_model: "gpt-7-nova", grok_model: "grok-4" };
    await (await supervisorFor({ ...s, provider: "claude-code" }, d))!.ask("S", "I", AGENT_DRAFT_SCHEMA);
    await (await supervisorFor({ ...s, provider: "codex" }, d))!.ask("S", "I", AGENT_DRAFT_SCHEMA);
    expect(asked.map((o) => o.model)).toEqual(["opus"]);
    expect(runs).toHaveLength(1);
    expect(runs[0][runs[0].indexOf("--model") + 1]).toBe("gpt-7-nova");
    expect(runs[0].join(" ")).not.toContain("opus");
    await (await providerFor({ ...s, provider: "claude-code", claude_model: "" }, d)).plan("x", ["api"]).catch(() => null);
    await (await providerFor({ ...s, provider: "codex", codex_model: "" }, d)).plan("x", ["api"]).catch(() => null);
    expect(asked[1]).not.toHaveProperty("model");
    expect(runs[1]).not.toContain("--model");
    // Grok drafts and supervises itself, with its own model: the built-in splitter isn't used
    const grokSupervisor = (await supervisorFor({ ...s, provider: "grok" }, d))!;
    expect(grokSupervisor.label).toBe("Grok (your subscription)");
    expect((await grokSupervisor.ask("S", "I", DECISION_SCHEMA)).question).toBe("Which?");
    const grokDraft = await providerFor({ ...s, provider: "grok" }, d);
    expect(grokDraft).toBeInstanceOf(GrokProvider);
    expect((await grokDraft.plan("x", ["api"])).tasks).toEqual([]);
    expect(await providerFor({ ...s, provider: "grok", grok_model: "" }, d)).toMatchObject({ name: "grok", model: "" });
    await (await providerFor({ ...s, provider: "grok", grok_model: "" }, d)).plan("x", ["api"]);
    expect(grokRuns.map((a) => a.includes("--model") ? a[a.indexOf("--model") + 1] : "")).toEqual(["grok-4", "grok-4", ""]);
    expect(runs).toHaveLength(2);                                                    // Codex wasn't asked again
  });

  it("moves a saved API key choice, or the built-in splitter, to Claude Code on your plan", () => {
    expect(cleanAgent({ provider: "anthropic" })).toMatchObject({ value: { provider: "claude-code" }, problems: [] });
    expect(cleanAgent({ provider: "fake" })).toMatchObject({ value: { provider: "claude-code" }, problems: [] });
    expect(cleanAgent({ provider: "codex" })).toMatchObject({ value: { provider: "codex" }, problems: [] });
  });
});

describe("a sub-agent's slot", () => {
  it("bound to a session works in that session's project only", () => {
    const known = new Map([["/code/a", "a"], ["/code/b", "b"]]);
    const made = newMission({ name: "X", goal: "g", criteria: "c", projects: ["/code/a", "/code/b"], agents: ["claude"] },
      known, 0, new MissionIds(), builtin(CUSTOM));
    const m = made.mission!;
    m.slots.developer = { sid: "s1", name: "a-1", root: "/code/a" };
    const task = { project: "b", agent: "claude", slot: "developer", goal: "g", changes: [], constraints: [], acceptance: [] };
    expect(slotProblem(m, task)).toBe("The supervisor gave developer a task in b, but developer works in a-1, in another project.");
    expect(slotProblem(m, { ...task, project: "a" })).toBe("");
  });
});

describe("the demo supervisor's draft of an agent", () => {
  const draft = async (description: string) =>
    (await new ScriptedSupervisor().ask("", `Open projects: ["terminall"]\n\nDescription:\n${description}`, AGENT_DRAFT_SCHEMA)) as
      { name: string; agents: string[] };

  it("takes Grok only by its capitalised name, so the word grok picks no agent", async () => {
    expect((await draft("Help me grok the parser in terminall.")).agents).toEqual([]);
    expect(await draft("Have Grok review the parser in terminall.")).toMatchObject({ agents: ["grok"], name: "Review the parser" });
    expect((await draft("Use the Grok CLI and Codex on terminall.")).agents).toEqual(["codex", "grok"]);
    expect((await draft("Have grok review the parser in terminall.")).name).toBe("Have grok review");
  });
});
