import { describe, expect, it } from "vitest";
import { cleanAgent, defaultAgent } from "../config/agentSettings";
import { providerFor, supervisorFor, type ProviderDeps } from "./agentProviders";
import { newMission, MissionIds } from "./missions";
import { listed, providerList } from "./modelTesting";
import { AGENT_DRAFT_SCHEMA } from "./protocol";
import { ScriptedSupervisor } from "./scriptedSupervisor";
import { slotProblem } from "./supervisorSteps";
import { systemFor } from "./supervisorSystem";
import { builtin, CUSTOM, PRODUCT_MANAGER } from "./types";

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
});

describe("who drafts and who supervises", () => {
  it("follows Settings › Agent, with Claude Code's model pinned to the setting", async () => {
    const s = { ...defaultAgent(), provider: "claude-code" as const, model: "claude-sonnet-5-5" as const };
    const p = await providerFor(s, deps());
    expect([p.name, (p as unknown as { model: string }).model]).toEqual(["claude-code", "claude-sonnet-5-5"]);
    expect((await supervisorFor(s, deps()))!.label).toBe("Claude Code (your subscription)");
    expect(await supervisorFor(defaultAgent(), deps())).toBeNull();                 // the splitter can't supervise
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

  it("moves a saved API key choice to Claude Code on your plan", () => {
    expect(cleanAgent({ provider: "anthropic" })).toMatchObject({ value: { provider: "claude-code" }, problems: [] });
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
