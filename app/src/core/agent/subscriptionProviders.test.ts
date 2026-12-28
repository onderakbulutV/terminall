// Drafting through the user's own plan: Claude Code's SDK and the codex command, with fakes here.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { ClaudeCodeProvider, type ClaudeSdk } from "./claudeCodeProvider";
import { cliEnv, cliVersion, findCli, ownPath, isDraftDir, spawnCli, type CliTools, type RunCli } from "./cli";
import { CodexProvider } from "./codexProvider";
import { ProviderError } from "./plan";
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

/** Claude Code's SDK answering each question with `reply`; what it was asked is kept. */
function claudeSdk(reply: (asked: Asked) => AsyncIterable<unknown>): { sdk: ClaudeSdk; asked: Asked[] } {
  const asked: Asked[] = [];
  return { asked, sdk: { executable: "", env: { PATH: "/usr/bin" }, draftsDir: drafts,
    load: async () => (params) => { asked.push(params); return reply(params); } } };
}
type Asked = { prompt: string; options: Record<string, unknown> };

const answers = (...messages: unknown[]) => () => (async function* () { yield* messages; })();
const answered = (output: unknown) => answers({ type: "result", subtype: "success", is_error: false, structured_output: output });

describe("Claude Code", () => {
  it("runs without tools, settings or a saved session", async () => {
    const { sdk, asked } = claudeSdk(answered(TASKS));
    const plan = await new ClaudeCodeProvider({ sdk, instructions: "Add tests." }).plan("Add a rate limiter to api", ["api", "web"]);
    expect((plan.tasks as { project: string }[]).map((t) => t.project)).toEqual(["api"]);
    const [{ prompt, options }] = asked;
    expect(prompt).toContain("Add a rate limiter to api");
    expect(options).toMatchObject({ tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false,
      extraArgs: { "disable-slash-commands": null }, outputFormat: { type: "json_schema", schema: SCHEMA }, env: { PATH: "/usr/bin" } });
    expect(String(options.systemPrompt).endsWith("Add tests.")).toBe(true);
    expect(options).not.toHaveProperty("model");
    expect(options).not.toHaveProperty("pathToClaudeCodeExecutable");      // the SDK's own
    expect(options.cwd).toBe(drafts);
    expect(existsSync(drafts)).toBe(true);
    expect(JSON.stringify({ prompt, options })).not.toContain(HOME);
  });

  it("gives a safe message for a failed run", async () => {
    const failed = claudeSdk(answers({ type: "result", subtype: "error", is_error: true, result: "Not logged in. Please log in: Add a rate limiter" }));
    const error = await new ClaudeCodeProvider({ sdk: failed.sdk }).plan("Add a rate limiter", ["api"]).then(() => new Error("no error"), (e: Error) => e);
    expect(error.message).toBe("Claude Code sign-in expired. Sign in again.");
    expect((error as ProviderError).signIn).toBe("claude");
    const thrown = claudeSdk(() => (async function* () { throw new Error("Claude Code process exited: not logged in"); })());
    await expect(new ClaudeCodeProvider({ sdk: thrown.sdk }).plan("x", [])).rejects.toMatchObject({ message: "Claude Code sign-in expired. Sign in again.", signIn: "claude" });
    const slow = claudeSdk(({ options }) => (async function* () {
      const stop = (options.abortController as AbortController).signal;
      await new Promise((resolve) => stop.addEventListener("abort", resolve));
      throw new Error("aborted");
    })());
    await expect(new ClaudeCodeProvider({ sdk: slow.sdk, timeout: 0.05 }).plan("x", [])).rejects.toThrow("took longer than 4 minutes");
    await expect(new ClaudeCodeProvider({ sdk: claudeSdk(answered([1])).sdk }).plan("x", [])).rejects.toThrow("didn't answer in the expected shape");
    await expect(new ClaudeCodeProvider({ sdk: claudeSdk(answers()).sdk }).plan("x", [])).rejects.toThrow("couldn't answer");
    const quiet = claudeSdk(({ options }) => (async function* () {
      const stop = (options.abortController as AbortController).signal;
      await new Promise((resolve) => stop.addEventListener("abort", resolve));
    })());
    await expect(new ClaudeCodeProvider({ sdk: quiet.sdk, timeout: 0.05 }).plan("x", [])).rejects.toThrow("took longer than 4 minutes");
    const missing: ClaudeSdk = { ...quiet.sdk, load: async () => { throw new Error("Cannot find package"); } };
    await expect(new ClaudeCodeProvider({ sdk: missing }).plan("x", [])).rejects.toBeInstanceOf(ProviderError);
  });

  it("supervises with the same locked-down run as a draft, on the chosen model and executable", async () => {
    const { sdk, asked } = claudeSdk(answered({ action: "ask", question: "Which one?" }));
    const p = new ClaudeCodeProvider({ sdk: { ...sdk, executable: process.execPath }, model: "claude-opus-5-5" });
    expect((await p.ask("SYSTEM", "INPUT", DECISION_SCHEMA)).question).toBe("Which one?");
    expect(asked[0].prompt).toBe("INPUT");
    expect(asked[0].options).toMatchObject({ systemPrompt: "SYSTEM", tools: [], model: "claude-opus-5-5", pathToClaudeCodeExecutable: process.execPath,
      outputFormat: { type: "json_schema", schema: DECISION_SCHEMA } });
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

  it("drafts and supervises with the chosen model, and with its own default for none", async () => {
    const seen: string[][] = [];
    const run: RunCli = async (args) => {
      seen.push(args);
      writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(TASKS));
      return { code: 0, stdout: "", stderr: "" };
    };
    await new CodexProvider({ tools: tools(run), model: "gpt-7-nova" }).plan("x", ["api"]);
    await new CodexProvider({ tools: tools(run), model: "gpt-7-nova" }).ask("S", "I", DECISION_SCHEMA);
    await new CodexProvider({ tools: tools(run), model: "" }).plan("x", ["api"]);
    for (const args of seen.slice(0, 2)) {
      expect(args[args.indexOf("--model") + 1]).toBe("gpt-7-nova");
      expect(args[args.length - 1]).toContain("Answer only with the JSON");       // the prompt stays last
    }
    expect(seen[2]).not.toContain("--model");
  });
});

describe("the tools themselves", () => {
  it("names Claude Code when it isn't installed yet, without starting its SDK", async () => {
    const { sdk, asked } = claudeSdk(answered(TASKS));
    await expect(new ClaudeCodeProvider({ sdk: { ...sdk, executable: "/no/such/claude" } }).plan("x", ["api"]))
      .rejects.toThrow("Claude Code isn't installed. Install it in Settings › Providers.");
    expect(asked).toEqual([]);
  });

  it("names a missing tool", async () => {
    const none = tools(ok(TASKS), () => null);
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
    // Grok's own folder is looked in too, and it is where a Grok installed later will be
    const grok = join(dir, ".grok", "bin", "grok");
    expect(findCli("grok", "/nowhere", dir)).toBeNull();
    expect(ownPath("grok", "/nowhere", dir)).toBe(grok);
    mkdirSync(join(dir, ".grok", "bin"), { recursive: true });
    writeFileSync(grok, "", { mode: 0o755 });
    expect(findCli("grok", "/nowhere", dir)).toBe(grok);
    writeFileSync(join(local, "grok"), "", { mode: 0o755 });
    expect(ownPath("grok", "/nowhere", dir)).toBe(join(local, "grok"));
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

  it("draft in English unless another language is chosen", async () => {
    expect(systemPrompt().endsWith("Write every task in English, whatever language the request is written in.")).toBe(true);
    expect(systemPrompt("", "Turkish")).toContain("Write every task in Turkish");
    expect(systemPrompt("", "same")).toContain("in the language the request is written in");
    expect(systemPrompt("", "Klingon")).toContain("in English");                      // unknown: the default
    const { sdk, asked } = claudeSdk(answered(TASKS));
    await new ClaudeCodeProvider({ sdk, language: "Turkish" }).plan("istek", ["api"]);
    expect(asked[0].options.systemPrompt).toContain("Write every task in Turkish");
  });
});
