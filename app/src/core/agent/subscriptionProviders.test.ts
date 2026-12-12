// Drafting through the user's own plan: the official claude and codex commands, run with fakes here.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { ClaudeCodeProvider } from "./claudeCodeProvider";
import { cliEnv, cliVersion, findCli, isDraftDir, spawnCli, type CliTools, type RunCli } from "./cli";
import { CodexProvider } from "./codexProvider";
import { DECISION_SCHEMA } from "./protocol";
import { languageLine, SCHEMA, SYSTEM, systemPrompt } from "./prompts";

const TASKS = { tasks: [{ project: "api", goal: "Add a rate limiter", changes: [], constraints: [], acceptance: [], assumptions: [],
  source: "rate limiter" }], questions: [] };
const HOME = "/Users/test";

let drafts: string;

beforeEach(() => {
  drafts = join(tempDir(), "terminall-agent-drafts");
});

const tools = (run: RunCli, find: (name: string) => string | null = (name) => `/opt/fake/${name}`): CliTools =>
  ({ run, find, draftsDir: drafts });

const ok = (output: object): RunCli => async () => ({ code: 0, stdout: JSON.stringify({ type: "result", subtype: "success",
  is_error: false, structured_output: output }), stderr: "" });

describe("Claude Code", () => {
  it("runs without tools, settings or a saved session", async () => {
    const calls: [string[], string][] = [];
    const run: RunCli = async (args, cwd) => {
      calls.push([args, cwd]);
      return ok(TASKS)(args, cwd, 0);
    };
    const plan = await new ClaudeCodeProvider({ tools: tools(run), instructions: "Add tests." }).plan("Add a rate limiter to api", ["api", "web"]);
    expect((plan.tasks as { project: string }[]).map((t) => t.project)).toEqual(["api"]);
    const [[args, cwd]] = calls;
    expect(args.slice(0, 2)).toEqual(["/opt/fake/claude", "-p"]);
    for (const [flag, value] of [["--tools", ""], ["--setting-sources", ""], ["--output-format", "json"]]) {
      expect(args[args.indexOf(flag) + 1]).toBe(value);
    }
    for (const flag of ["--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"]) expect(args).toContain(flag);
    expect(args[args.indexOf("--system-prompt") + 1].endsWith("Add tests.")).toBe(true);
    expect(cwd).toBe(drafts);
    expect(existsSync(drafts)).toBe(true);
    expect(args.join(" ")).not.toContain(HOME);
  });

  it("gives a safe message for a failed run", async () => {
    const run: RunCli = async () => ({ code: 1, stdout: JSON.stringify({ type: "result", subtype: "error", is_error: true,
      result: "Not logged in. Please log in: Add a rate limiter" }), stderr: "" });
    const error = await new ClaudeCodeProvider({ tools: tools(run) }).plan("Add a rate limiter", ["api"]).then(() => new Error("no error"), (e: Error) => e);
    expect(error.message).toContain("isn't signed in");
    expect(error.message).not.toContain("rate limiter");
    const slow: RunCli = async () => ({ code: 124, stdout: "", stderr: "timed out" });
    await expect(new ClaudeCodeProvider({ tools: tools(slow) }).plan("x", [])).rejects.toThrow("took longer than 4 minutes");
    await expect(new ClaudeCodeProvider({ tools: tools(ok([1])) }).plan("x", [])).rejects.toThrow("didn't answer in the expected shape");
  });

  it("supervises with the same locked-down run as a draft, on the chosen model", async () => {
    let seen: string[] = [];
    const run: RunCli = async (args, cwd) => {
      seen = args;
      return ok({ action: "ask", question: "Which one?" })(args, cwd, 0);
    };
    const p = new ClaudeCodeProvider({ tools: tools(run), model: "claude-opus-5-5" });
    expect((await p.ask("SYSTEM", "INPUT", DECISION_SCHEMA)).question).toBe("Which one?");
    expect([seen[seen.indexOf("-p") + 1], seen[seen.indexOf("--system-prompt") + 1], seen[seen.indexOf("--tools") + 1]])
      .toEqual(["INPUT", "SYSTEM", ""]);
    expect(seen[seen.indexOf("--model") + 1]).toBe("claude-opus-5-5");
    expect(JSON.parse(seen[seen.indexOf("--json-schema") + 1])).toEqual(DECISION_SCHEMA);
    const draft = p.args("/bin/claude", "request", ["p"]);
    expect(draft[draft.indexOf("--model") + 1]).toBe("claude-opus-5-5");
    expect(new ClaudeCodeProvider({ tools: tools(run) }).args("/bin/claude", "r", [])).not.toContain("--model");
    const fail: RunCli = async () => ({ code: 1, stdout: "", stderr: "not logged in" });
    await expect(new ClaudeCodeProvider({ tools: tools(fail) }).ask("S", "I", DECISION_SCHEMA)).rejects.toThrow("isn't signed in");
  });
});

describe("Codex", () => {
  it("answers through its output file in a read-only sandbox", async () => {
    const seen: string[][] = [];
    const run: RunCli = async (args) => {
      seen.push(args);
      expect(JSON.parse(readFileSync(args[args.indexOf("--output-schema") + 1], "utf8"))).toEqual(SCHEMA);
      writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(TASKS));
      return { code: 0, stdout: "", stderr: "" };
    };
    const plan = await new CodexProvider({ tools: tools(run) }).plan("Add a rate limiter", ["api"]);
    expect((plan.tasks as { goal: string }[])[0].goal).toBe("Add a rate limiter");
    const [args] = seen;
    expect(args.slice(0, 2)).toEqual(["/opt/fake/codex", "exec"]);
    expect(args[args.indexOf("--sandbox") + 1]).toBe("read-only");
    expect(args).toContain("--ephemeral");
    const folder = args[args.indexOf("-C") + 1];
    expect(isDraftDir(folder, drafts)).toBe(true);
    expect(existsSync(folder)).toBe(false);                 // its own folder, removed afterwards
  });

  it("is an error without an answer", async () => {
    const limit: RunCli = async () => ({ code: 1, stdout: "", stderr: "You've hit your usage limit" });
    await expect(new CodexProvider({ tools: tools(limit) }).plan("x", ["api"])).rejects.toThrow(/limit/);
    const silent: RunCli = async () => ({ code: 0, stdout: "", stderr: "" });
    await expect(new CodexProvider({ tools: tools(silent) }).plan("x", ["api"])).rejects.toThrow("expected shape");
  });

  it("supervises read-only, each call in its own folder", async () => {
    const folders: string[] = [];
    const run: RunCli = async (args) => {
      folders.push(args[args.indexOf("-C") + 1]);
      expect(args[args.length - 1]).toBe("S\n\nAnswer only with the JSON. Don't run commands or read files.\n\nI");
      writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ action: "fail", summary: "No way" }));
      return { code: 0, stdout: "", stderr: "" };
    };
    const p = new CodexProvider({ tools: tools(run) });
    const answers = await Promise.all([p.ask("S", "I", DECISION_SCHEMA), p.ask("S", "I", DECISION_SCHEMA)]);
    expect(answers.map((a) => a.summary)).toEqual(["No way", "No way"]);
    expect(new Set(folders).size).toBe(2);
  });
});

describe("the tools themselves", () => {
  it("names a missing tool", async () => {
    const none = tools(ok(TASKS), () => null);
    await expect(new ClaudeCodeProvider({ tools: none }).plan("x", ["api"])).rejects.toThrow("isn't installed");
    await expect(new CodexProvider({ tools: none }).plan("x", ["api"])).rejects.toThrow("isn't installed");
    expect(await cliVersion("codex", none)).toBeNull();
  });

  it("shows versions short", async () => {
    const say = (stdout: string): RunCli => async () => ({ code: 0, stdout, stderr: "" });
    expect(await cliVersion("claude", tools(say("2.1.333 (Claude Code)\n")))).toBe("v2.1.333");
    expect(await cliVersion("codex", tools(say("codex-cli 0.173.0\n")))).toBe("v0.173.0");
    expect(await cliVersion("codex", tools(say("dev build")))).toBe("installed");
  });

  it("finds a tool on PATH, or where its installer puts it", () => {
    const dir = tempDir();
    const local = join(dir, ".local", "bin");
    mkdirSync(local, { recursive: true });
    writeFileSync(join(local, "claude"), "#!/bin/sh\n");
    chmodSync(join(local, "claude"), 0o755);
    writeFileSync(join(dir, "codex"), "not executable");
    expect(findCli("claude", "/nowhere", dir)).toBe(join(local, "claude"));
    expect(findCli("codex", dir, "/nowhere", (p) => p === join(dir, "codex"))).toBe(join(dir, "codex"));
    expect(findCli("codex", dir, dir)).toBeNull();
  });

  it("runs a process with its own environment, and reports a timeout or a missing program", async () => {
    const run = spawnCli({ PATH: "/usr/bin:/bin", GREETING: "hi" });
    const cwd = tempDir();
    expect(await run(["/bin/sh", "-c", 'echo "$GREETING" && pwd -P && echo oops >&2; exit 3'], cwd, 10))
      .toEqual({ code: 3, stdout: `hi\n${realpathSync(cwd)}\n`, stderr: "oops\n" });
    expect(await run(["/bin/sh", "-c", "sleep 5"], cwd, 0.2)).toEqual({ code: 124, stdout: "", stderr: "timed out" });
    expect((await run(["/nowhere/claude", "-p"], cwd, 10)).code).toBe(127);
  });

  it("doesn't pass the shell's API credentials on", () => {
    const env = cliEnv({ ANTHROPIC_API_KEY: "sk-ant-x", OPENAI_API_KEY: "sk-x", HOME_HINT: "kept" });
    expect(env).toEqual({ HOME_HINT: "kept" });
  });

  it("knows a draft in progress isn't one of the user's sessions", () => {
    expect(isDraftDir(drafts, drafts)).toBe(true);
    expect(isDraftDir(join(drafts, "codex-1"), drafts)).toBe(true);
    expect(isDraftDir(join(drafts, ".."), drafts)).toBe(false);
    expect(isDraftDir("", drafts)).toBe(false);
  });
});

describe("the instructions", () => {
  it("add the developer's standing instructions", () => {
    expect(systemPrompt("")).toBe(SYSTEM + "\n" + languageLine("English"));
    expect(systemPrompt("  Keep comments in English. ").endsWith("\nKeep comments in English.")).toBe(true);
  });

  it("draft in English unless another language is chosen", () => {
    expect(systemPrompt().endsWith("Write every task in English, whatever language the request is written in.")).toBe(true);
    expect(systemPrompt("", "Turkish")).toContain("Write every task in Turkish");
    expect(systemPrompt("", "same")).toContain("in the language the request is written in");
    expect(systemPrompt("", "Klingon")).toContain("in English");                      // unknown: the default
    const args = new ClaudeCodeProvider({ tools: tools(ok(TASKS)), language: "Turkish" }).args("/x/claude", "istek", ["api"]);
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("Write every task in Turkish");
  });
});
