// Drafting and supervising through the grok command run headless, with a fake in its place.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { isDraftDir, type CliResult, type CliTools, type RunCli } from "./cli";
import { GROK_LOCKDOWN, GROK_TOO_OLD, GrokProvider, readAnswer } from "./grokProvider";
import { ProviderError } from "./plan";
import { AGENT_DRAFT_SCHEMA, DECISION_SCHEMA } from "./protocol";
import { SCHEMA } from "./prompts";
import { fitsSchema } from "./schemaCheck";

const TASKS = { tasks: [{ project: "api", agent: "any", after: -1, goal: "Add a rate limiter", changes: [], constraints: [],
  acceptance: [], assumptions: [], source: "rate limiter" }], questions: [] };
const DECISION = { action: "ask", assessment: "", criteria: [], task: { project: "", agent: "any", slot: "", goal: "", changes: [],
  constraints: [], acceptance: [], model: "", model_reason: "" }, helpers: [], question: "Which one?", summary: "", branch: "", name: "", progress: "made", notes: [] };
const HELP = `Usage: grok [OPTIONS] [COMMAND]

Options:
  -p, --single <PROMPT>             Send one prompt
  -m, --model <MODEL>               Choose a model
      --output-format <FMT>         plain, json or streaming-json
      --tools <TOOLS>               Allowlist of built-in tools (headless only)
      --disallowed-tools <TOOLS>    Denylist of built-in tools (headless only)
      --sandbox <PROFILE>           Sandbox profile
`;

let drafts: string;

beforeEach(() => {
  drafts = join(tempDir(), "terminall-agent-drafts");
});

/** A fake grok: `--help` prints `help`, a prompt gets `reply`; every run's arguments and folder are kept. */
function fakeGrok(reply: (args: string[]) => CliResult, help = HELP) {
  const runs: { args: string[]; cwd: string; existed: boolean }[] = [];
  const run: RunCli = async (args, cwd) => {
    runs.push({ args, cwd, existed: existsSync(cwd) });
    return args[1] === "--help" ? { code: 0, stdout: help, stderr: "" } : reply(args);
  };
  const tools: CliTools = { run, find: (name) => (name === "grok" ? "/opt/fake/grok" : null), draftsDir: drafts };
  return { tools, runs, prompts: () => runs.filter((r) => r.args[1] === "-p") };
}

const says = (answer: unknown, wrap = (s: string) => s): (() => CliResult) => () => ({ code: 0, stderr: "",
  stdout: JSON.stringify({ text: wrap(typeof answer === "string" ? answer : JSON.stringify(answer)), stopReason: "EndTurn",
    sessionId: "s-1", requestId: "r-1" }, null, 2) });

describe("Grok", () => {
  it("drafts headless with its tools locked down, the prompt in place and its CLI's default model", async () => {
    const grok = fakeGrok(says(TASKS));
    const plan = await new GrokProvider({ tools: grok.tools, instructions: "Add tests." }).plan("Add a rate limiter to api", ["api"]);
    expect((plan.tasks as { goal: string }[])[0].goal).toBe("Add a rate limiter");
    const [{ args }] = grok.prompts();
    expect(args.slice(0, 2)).toEqual(["/opt/fake/grok", "-p"]);
    expect(args[2]).toContain("Add a rate limiter to api");
    expect(args[2]).toContain("Add tests.");
    expect(args[2]).toContain(JSON.stringify(SCHEMA));
    expect(args.slice(3)).toEqual(["--output-format", "json", ...GROK_LOCKDOWN]);
    expect(args).not.toContain("--model");
    expect(args).not.toContain("--always-approve");
    expect(args).not.toContain("--yolo");
  });

  it("starts Grok's background service first, where Grok has one, and passes on what that says of the plan", async () => {
    const usage: (number | null)[] = [];
    const answered = says(TASKS);
    const grok = fakeGrok((args) => (args[1] === "usage" ? { code: 0, stderr: "", stdout: '{"period":"weekly","usedPercent":12,"resetsAt":"2027-01-02T14:00:00Z"}' }
      : answered()), `${HELP}\nCommands:\n  usage          Print your plan's usage limit\n`);
    await new GrokProvider({ tools: grok.tools, usage: (r) => usage.push(r.usedPercent) }).plan("x", ["api"]);
    expect(grok.runs.map((r) => r.args[1])).toEqual(["--help", "usage", "-p"]);
    expect(usage).toEqual([12]);
  });

  it("passes the chosen model, for a draft and for a supervisor's question", async () => {
    const grok = fakeGrok((args) => says(args[2].includes('"action"') ? DECISION : TASKS)());
    const p = new GrokProvider({ tools: grok.tools, model: "grok-4" });
    await p.plan("x", ["api"]);
    expect((await p.ask("SYSTEM", "INPUT", DECISION_SCHEMA)).question).toBe("Which one?");
    for (const { args } of grok.prompts()) {
      expect(args.slice(3, 7)).toEqual(["--output-format", "json", "--model", "grok-4"]);
      expect(args.slice(7)).toEqual(GROK_LOCKDOWN);
    }
    const prompt = grok.prompts()[1].args[2];
    expect(prompt.startsWith("SYSTEM\n\n")).toBe(true);
    expect(prompt.endsWith("\n\nINPUT")).toBe(true);
  });

  it("runs each call in a new folder of its own and removes it afterwards, also when it fails", async () => {
    const grok = fakeGrok(says(DECISION));
    const p = new GrokProvider({ tools: grok.tools });
    await Promise.all([p.ask("S", "I", DECISION_SCHEMA), p.ask("S", "I", DECISION_SCHEMA)]);
    const folders = grok.prompts().map((r) => r.cwd);
    expect(new Set(folders).size).toBe(2);
    for (const r of grok.runs) {
      expect(r.existed).toBe(true);
      expect(isDraftDir(r.cwd, drafts)).toBe(true);
      expect(r.cwd).not.toBe(drafts);
    }
    for (const folder of folders) expect(existsSync(folder)).toBe(false);
    const broken = fakeGrok(() => ({ code: 0, stdout: "not json", stderr: "" }));
    await new GrokProvider({ tools: broken.tools }).ask("S", "I", DECISION_SCHEMA).catch(() => null);
    expect(existsSync(broken.prompts()[0].cwd)).toBe(false);
  });

  it("reads the answer from Grok's JSON result, also inside a code fence", async () => {
    const fenced = fakeGrok(says(TASKS, (s) => "```json\n" + s + "\n```"));
    expect((await new GrokProvider({ tools: fenced.tools }).plan("x", ["api"])).tasks).toEqual(TASKS.tasks);
    const noted = fakeGrok(() => ({ code: 0, stderr: "", stdout: `Update available\n${JSON.stringify({ text: JSON.stringify(DECISION) })}\n` }));
    expect((await new GrokProvider({ tools: noted.tools }).ask("S", "I", DECISION_SCHEMA)).action).toBe("ask");
  });

  it("is a clear error for malformed output, never repeating it", async () => {
    const outputs = ["", "not json", JSON.stringify({ stopReason: "EndTurn" }), JSON.stringify({ text: "Sure! Here are the tasks." }),
      JSON.stringify({ text: "[1, 2]" }), JSON.stringify({ text: JSON.stringify({ tasks: "secret plan" }) }),
      JSON.stringify({ text: JSON.stringify({ ...TASKS, extra: true }) }),
      JSON.stringify({ text: JSON.stringify({ ...TASKS, tasks: [{ ...TASKS.tasks[0], agent: "gpt" }] }) })];
    for (const stdout of outputs) {
      const grok = fakeGrok(() => ({ code: 0, stdout, stderr: "" }));
      const error = await new GrokProvider({ tools: grok.tools }).plan("x", ["api"]).then(() => new Error("no error"), (e: Error) => e);
      expect(error).toBeInstanceOf(ProviderError);
      expect(error.message).toBe("Grok didn't answer in the expected shape.");
    }
    const failed = fakeGrok(() => ({ code: 2, stdout: "", stderr: "something broke: Add a cache" }));
    const error = await new GrokProvider({ tools: failed.tools }).plan("Add a cache", ["api"]).then(() => new Error("no error"), (e: Error) => e);
    expect(error.message).toBe("Grok couldn't answer (exit code 2).");
  });

  it("refuses a Grok that can't restrict its tools, before sending it anything", async () => {
    for (const help of [HELP.replace(/.*--tools .*\n/, ""), HELP.replace(/.*--sandbox.*\n/, ""), "Usage: grok [OPTIONS]\n"]) {
      const grok = fakeGrok(says(TASKS), help);
      await expect(new GrokProvider({ tools: grok.tools }).plan("x", ["api"])).rejects.toThrow(GROK_TOO_OLD);
      expect(grok.prompts()).toEqual([]);
      expect(existsSync(grok.runs[0].cwd)).toBe(false);
    }
    const none: CliTools = { run: async () => { throw new Error("not run"); }, find: () => null, draftsDir: drafts };
    await expect(new GrokProvider({ tools: none }).plan("x", ["api"])).rejects.toThrow("Grok isn't installed");
  });
});

describe("an answer's shape", () => {
  it("is checked against the schema it was asked for", () => {
    expect(fitsSchema(TASKS, SCHEMA)).toBe(true);
    expect(fitsSchema(DECISION, DECISION_SCHEMA)).toBe(true);
    expect(fitsSchema({ ...DECISION, criteria: [{ criterion: "c", met: "yes", evidence: "" }] }, DECISION_SCHEMA)).toBe(false);
    expect(fitsSchema({ ...DECISION, action: "dance" }, DECISION_SCHEMA)).toBe(false);
    const { question: _, ...missing } = DECISION;
    expect(fitsSchema(missing, DECISION_SCHEMA)).toBe(false);
    const form = { name: "N", role: "", goal: "G", criteria: [], constraints: [], projects: [], agents: ["grok"], rounds: 6, questions: [] };
    expect(fitsSchema(form, AGENT_DRAFT_SCHEMA)).toBe(true);
    expect(fitsSchema({ ...form, rounds: 1.5 }, AGENT_DRAFT_SCHEMA)).toBe(false);
    expect(fitsSchema({ ...form, agents: ["gpt"] }, AGENT_DRAFT_SCHEMA)).toBe(false);
  });

  it("is read from Grok's result only when it holds an object", () => {
    expect(readAnswer(JSON.stringify({ text: 'Here it is: {"a": 1} — done.' }))).toEqual({ a: 1 });
    expect(() => readAnswer(JSON.stringify({ text: "null" }))).toThrow(ProviderError);
  });
});
