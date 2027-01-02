// Agent types (types.ts, typesStore.ts): defined once, checked before they are kept, saved as Python saves them.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN, builtin, check, CUSTOM_INSTRUCTIONS, fromJson, isWorker, ALLY_INSTRUCTIONS, PRODUCT_MANAGER, reviewRule, toJson, WORKER_NAMES,
  WORKERS,
} from "./types";
import { PYTHON, REVIEWER } from "./typesReference";
import { AgentTypes } from "./typesStore";

const file = (): string => join(mkdtempSync(join(tmpdir(), "terminall-types-")), "agent-types.json");

describe("agent types", () => {
  it("are checked before they are kept", () => {
    const path = file();
    const types = new AgentTypes(path);
    for (const [change, problem] of [
      [{ name: "" }, "name"], [{ instructions: " " }, "instructions"],
      [{ sub_agents: [{ label: "A", worker: "gpt" }] }, "Claude Code or Codex"],
      [{ sub_agents: [{ label: "A", worker: "codex" }, { label: "a", worker: "claude" }] }, "own name"],
      [{ sub_agents: [0, 1, 2, 3, 4].map((i) => ({ label: `S${i}`, worker: "codex" })) }, "at most 4"],
      [{ sub_agents: [{ label: "A", worker: "codex", keeps_plan: true }, { label: "B", worker: "codex", keeps_plan: true }] }, "Only one"],
    ] as const) {
      expect(types.put({ ...REVIEWER, ...change }).problem).toContain(problem);
    }
    const { type: t, problem } = types.put(REVIEWER);
    expect(problem).toBe("");
    expect(t!.id.startsWith("type-")).toBe(true);
    expect(t!.subAgents.map((s) => s.id)).toEqual(["reviewer", "fixer"]);
    expect(t!.sessions()).toEqual({ codex: 1, claude: 1 });
    expect(t!.mechanics()).toContain("- reviewer: ");
    expect(types.put({ ...REVIEWER, id: "product-manager" }).problem).toContain("can't be changed");
    expect(types.delete("custom")).toContain("can't be deleted");
    const again = new AgentTypes(path);                                     // kept on disk
    expect(again.all().map((x) => x.name)).toEqual(["Ally", "Custom agent", "Reviewer and fixer"]);
  });

  it("are built in with Python's texts, fields and rules", () => {
    expect(BUILTIN.map(toJson)).toEqual(PYTHON.builtin);
    expect(builtin(PRODUCT_MANAGER)!.mechanics()).toBe(PYTHON.pmMechanics);
    expect(ALLY_INSTRUCTIONS.startsWith("You lead a piece of work for a developer, ")).toBe(true);
    expect(CUSTOM_INSTRUCTIONS.startsWith("You are a careful engineering lead.")).toBe(true);
    expect(builtin("nope")).toBeNull();
    expect(() => {
      (builtin(PRODUCT_MANAGER)!.subAgents as unknown[]).push(1);           // shared by everyone: never changed
    }).toThrow();
  });

  it("are saved and shown exactly as Python saves and shows them", () => {
    const path = file();
    const types = new AgentTypes(path);
    const { type: t } = types.put(REVIEWER);
    expect(t!.mechanics()).toBe(PYTHON.reviewerMechanics);
    expect(readFileSync(path, "utf8")).toBe(PYTHON.saved);
    expect(types.view()).toEqual(PYTHON.view);
  });

  it("say what was left out of a file that can't be read whole", () => {
    const path = file();
    writeFileSync(path, "{not json");
    expect(new AgentTypes(path).problems).toEqual(["Your agent types couldn't be read (JSONDecodeError); the built-in ones are there."]);
    writeFileSync(path, Buffer.from([0x7b, 0xff, 0x7d]));
    expect(new AgentTypes(path).problems).toEqual(["Your agent types couldn't be read (UnicodeDecodeError); the built-in ones are there."]);
    writeFileSync(path, JSON.stringify({ types: [{ ...REVIEWER, id: "custom" }, { name: "x" }, { ...REVIEWER, id: "mine" }, { ...REVIEWER, id: "mine" }] }));
    const types = new AgentTypes(path);
    expect(types.problems).toEqual(["An agent type was left out: Write its instructions: who the agent is and what it is responsible for."]);
    expect(types.own.map((t) => t.id)).toEqual(["type-1", "mine", "type-2"]);   // ids already taken get new ones
  });

  it("take Grok as a third kind of worker, kept and restored like the others", () => {
    expect(WORKERS).toEqual(["claude", "codex", "grok"]);
    expect(WORKER_NAMES.grok).toBe("Grok");
    expect([isWorker("grok"), isWorker("claude"), isWorker("codex"), isWorker("gpt"), isWorker(undefined)])
      .toEqual([true, true, true, false, false]);
    const { type: t, problem } = check({ ...REVIEWER, sub_agents: [{ label: "Reviewer", worker: "grok", read_only: true },
      { label: "Fixer", worker: "claude" }] });
    expect(problem).toBe("");
    expect(t!.subAgents.map((s) => [s.id, s.worker])).toEqual([["reviewer", "grok"], ["fixer", "claude"]]);
    expect(t!.workers()).toEqual(["claude", "grok"]);
    expect(t!.sessions()).toEqual({ grok: 1, claude: 1 });
    const back = fromJson(JSON.parse(JSON.stringify(toJson(t!))));
    expect(back && toJson(back)).toEqual(toJson(t!));
  });

  it("keep a running agent's copy as it was, and refuse what can't be used", () => {
    const t = check(REVIEWER).type!;
    t.id = "type-7";
    const copy = fromJson({ ...toJson(t), builtin: true });
    expect(copy && toJson(copy)).toEqual({ ...toJson(t), builtin: true });
    expect(fromJson({ ...toJson(t), name: "" })).toBeNull();
    expect(fromJson("nope")).toBeNull();
    expect(check({ ...REVIEWER, max_steps: true }).type!.maxSteps).toBe(6);
    expect(check({ ...REVIEWER, max_steps: 99 }).type!.maxSteps).toBe(30);
    expect(check({ ...REVIEWER, one_branch: true, sub_agents: [REVIEWER.sub_agents[0]] }).type!.oneBranch).toBe(false);
  });

  it("may have several of one sub-agent, as many as its supervisor needs", () => {
    const several = (up_to: unknown, more = {}) => check({ ...REVIEWER, sub_agents: [{ label: "Fixer", worker: "claude", instructions: "Fixes", up_to, ...more }] });
    const t = several(3).type!;
    expect(t.members().map((s) => [s.id, s.label])).toEqual([["fixer-1", "Fixer 1"], ["fixer-2", "Fixer 2"], ["fixer-3", "Fixer 3"]]);
    expect([t.sub("fixer-3")?.instructions, t.sub("fixer-4"), t.sub("fixer")]).toEqual(["Fixes", null, null]);
    expect(t.mechanics()).toContain("- fixer-1 to fixer-3: Fixes. You decide how many of these the work needs: only fixer-1, unless");
    expect(fromJson(JSON.parse(JSON.stringify(toJson(t))))!.members()).toHaveLength(3);
    expect([several(99), several(0), several("2"), several(4, { keeps_plan: true })].map((c) => c.type!.subAgents[0].upTo)).toEqual([4, 1, 1, 1]);   // one plan, one planner
    expect(check({ ...REVIEWER, sub_agents: [{ label: "Fixer", worker: "claude", up_to: 2 }, { label: "Fixer 2", worker: "claude" }] }).problem).toContain("Two sub-agents");
  });

  it("are removed, and a missing one is said plainly", () => {
    const types = new AgentTypes(null);
    const { type: t } = types.put(REVIEWER);
    expect(types.delete(t!.id)).toBe("");
    expect(types.delete(t!.id)).toBe("No such agent type.");
  });
});

describe("a reviewer's rule", () => {
  it("reviews the code the step names until something was built, then only what changed", () => {
    expect(reviewRule("", ["Tests pass"], false)).toBe("Review the code this step names, and judge it by this step's goal and "
      + "acceptance criteria and the agent's success criteria: Tests pass. Report bugs, missing behaviour and failing checks; "
      + "leave out style and naming.");
    expect(reviewRule("feature/retry", [], true)).toBe("Review only what changed on the branch feature/retry (its diff), and "
      + "judge it by this step's goal and acceptance criteria. Report bugs, missing behaviour and failing checks; leave out "
      + "style and naming.");
  });
});
