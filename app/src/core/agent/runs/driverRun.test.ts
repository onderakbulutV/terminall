// Background runs through the chat drivers, with a stand-in SDK and server playing the agents.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { StartQuery } from "../../drivers/claude/claudeEngine";
import type { LineWire } from "../../drivers/rpc";
import { codexEngine } from "../../drivers/codex/codexEngine";
import { grokEngine } from "../../drivers/grok/grokEngine";
import { check } from "../safety";
import { realpath } from "../safetyPaths";
import { claudeAgent, codexAgent } from "./agents";
import { DriverRun } from "./driverRun";
import { finished, message, resolved, started } from "./events";
import { RunError } from "./errors";
import type { RunSystem } from "./processRun";
import { realSystem } from "./system";
import { end, NO_SYSTEM, Recorder, waitUntil } from "./testing";

type Can = (tool: string, input: Record<string, unknown>, o: { signal: AbortSignal; description?: string }) => Promise<{ behavior: string }>;
type Script = (text: string, can: Can, options: Record<string, unknown>) => AsyncGenerator<unknown>;

const never = new AbortController().signal;
const result = (text: string) => ({ type: "result", subtype: "success", is_error: false, result: text });
const assistant = (...content: unknown[]) => ({ type: "assistant", parent_tool_use_id: null, message: { content } });

/** Claude Code's SDK playing `script` for each message the run sends. */
function claudeSdk(script: Script) {
  const options: Record<string, unknown>[] = [];
  const start: StartQuery = ({ prompt, options: o }) => {
    options.push(o);
    async function* run() {
      yield { type: "system", subtype: "init", session_id: "s-1", parent_tool_use_id: null };
      for await (const m of prompt) yield* script(String((m as { message: { content: string } }).message.content), o.canUseTool as Can, o);
    }
    const it = run();
    return Object.assign(it, { interrupt: async () => undefined, close: () => void it.return(undefined) });
  };
  return { start, options };
}

function claudeRun(script: Script, root = "/tmp", system: RunSystem = NO_SYSTEM) {
  const sdk = claudeSdk(script);
  const ev = new Recorder();
  const run = new DriverRun(root, ev.sink, system, claudeAgent(system, "", async () => sdk.start));
  return { run, ev, sdk };
}

/** Codex's server answering the run's requests; the test says the rest. */
function codexServer() {
  const sent: Record<string, any>[] = [];
  const refuse = new Map<string, string | Record<string, unknown>>();
  let hear: (line: string) => void = () => undefined;
  let gone: (why: string) => void = () => undefined;
  const results: Record<string, unknown> = { "thread/start": { thread: { id: "t-1" } }, "turn/start": { turn: { id: "turn-1" } } };
  const wire: LineWire = {
    send: (line) => {
      const m = JSON.parse(line);
      sent.push(m);
      if (!m.method || m.id === undefined) return;
      const why = refuse.get(m.method);
      const error = typeof why === "string" ? { code: 1, message: why } : why;
      queueMicrotask(() => hear(JSON.stringify(error ? { id: m.id, error } : { id: m.id, result: results[m.method] ?? {} })));
    },
    onLine: (listener) => { hear = listener; },
    onClose: (listener) => { gone = listener; },
    close: () => gone(""),
  };
  return { wire, sent, refuse, results, say: (m: unknown) => hear(JSON.stringify(m)), gone: (why: string) => gone(why),
    sentFor: (method: string) => sent.find((m) => m.method === method) };
}

function codexRun(root = "/code/app") {
  const server = codexServer();
  const ev = new Recorder();
  const run = new DriverRun(root, ev.sink, NO_SYSTEM, { name: "codex", binary: "codex", driver: () => codexEngine(() => server.wire) });
  return { run, ev, server };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("Claude Code in the background", () => {
  it("may read the agents' step and plan files without asking, and nothing more when there are none", async () => {
    const sdk = claudeSdk(async function* () { yield result("ok"); });
    const readable = new DriverRun("/tmp", new Recorder().sink, NO_SYSTEM, claudeAgent(NO_SYSTEM, "", async () => sdk.start, ["/data/agent-steps"]));
    await readable.start("x");
    const plain = new DriverRun("/tmp", new Recorder().sink, NO_SYSTEM, claudeAgent(NO_SYSTEM, "", async () => sdk.start));
    await plain.start("x");
    await waitUntil(() => sdk.options.length === 2);
    expect(sdk.options[0].additionalDirectories).toEqual(["/data/agent-steps"]);
    expect(sdk.options[1]).not.toHaveProperty("additionalDirectories");
  });

  it("takes the developer's words while its turn is under way, and none after it", async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((r) => { open = r; });
    const seen: string[] = [];
    const { run, ev } = claudeRun(async function* (text) {
      seen.push(text);
      if (seen.length === 1) await gate;
      yield result("Done.");
    });
    await run.start("Build it");
    await waitUntil(() => seen.length === 1);
    expect(await run.steer("Use the retry helper")).toBe(true);
    open();
    await waitUntil(() => ev.of("finished").length);
    expect(await run.steer("Too late")).toBe(false);
  });

  it("turns its messages into a run's events", async () => {
    const said: string[] = [];
    const { run, ev } = claudeRun(async function* (_text, can) {
      yield assistant({ type: "text", text: "Looking." }, { type: "tool_use", id: "u1", name: "Bash", input: { command: "ls" } });
      said.push((await can("Bash", { command: "npm test" }, { signal: never, description: "Run tests" })).behavior);
      said.push((await can("Edit", { file_path: "/p/a.py", old_string: "x = 1", new_string: "x = 2" }, { signal: never })).behavior);
      yield result(" All done. ");
    });
    await run.start("Do it");
    await waitUntil(() => ev.of("approval").length === 1);
    expect(ev.of("started")).toEqual([started("s-1")]);
    expect(ev.of("message")).toEqual([message("Looking.")]);
    expect(ev.of("activity").map((e) => e.text)).toEqual(["Bash: ls"]);
    const a = ev.of("approval")[0];
    expect([a.kind, a.title]).toEqual(["Bash", "Run tests"]);
    expect(a.detail).toContain("npm test");
    expect(run.answer(a.id, true)).toBe(true);
    expect(run.answer(a.id, true)).toBe(false);                     // once
    await waitUntil(() => ev.of("approval").length === 2);
    const b = ev.of("approval")[1];
    expect(b.detail).toContain("- x = 1");
    expect(b.detail).toContain("+ x = 2");
    expect(run.answer(b.id, false)).toBe(true);
    await waitUntil(() => ev.of("finished").length);
    expect(said).toEqual(["allow", "deny"]);
    expect(ev.of("resolved")).toEqual([resolved(a.id), resolved(b.id)]);
    expect(ev.of("finished")).toEqual([finished(true, "All done.", "")]);
  });

  it("keeps running while a task it started in the background works", async () => {
    const { run, ev } = claudeRun(async function* () {
      yield { type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1" }] };
      yield result("It runs; I'll answer when done.");
      yield { type: "system", subtype: "background_tasks_changed", tasks: [] };
      yield { type: "system", subtype: "init", session_id: "s-1" };          // its next turn: not a new run
      yield result("done");
    });
    await run.start("Do it");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("activity").map((e) => e.text)).toContain("waits for 1 background task it started");
    expect(ev.of("finished")).toEqual([finished(true, "done", "")]);
    expect(ev.of("started")).toEqual([started("s-1")]);
  });

  it("ends marked when its plan is used up, whether it is refused or would wait for hours", async () => {
    const refused = claudeRun(async function* () {
      yield { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 5000 } };
      yield { ...assistant({ type: "text", text: "You've hit your session limit" }), error: "rate_limit" };
      yield { type: "result", subtype: "success", is_error: true, result: "You've hit your session limit · resets 3pm" };
    });
    await refused.run.start("Do it");
    await waitUntil(() => refused.ev.of("finished").length);
    expect(refused.ev.of("finished")[0]).toMatchObject({ ok: false, limited: true, error: "You've hit your session limit · resets 3pm" });
    const waits = claudeRun(async function* () {
      yield { type: "system", subtype: "api_retry", attempt: 1, usage_limit: { rate_limit_type: "five_hour", resets_at: 5000 } };
      await new Promise(() => undefined);
    });
    await waits.run.start("Do it");
    await waitUntil(() => waits.ev.of("finished").length);
    expect(waits.ev.of("finished")[0]).toMatchObject({ ok: false, limited: true });
    expect(waits.ev.of("usage")).toMatchObject([{ window: "five_hour", status: "rejected", resetsAt: 5000 }]);
  });

  it("finishes a failed turn without an answer", async () => {
    const { run, ev } = claudeRun(async function* () {
      yield { type: "result", subtype: "error_max_turns", is_error: true };
    });
    await run.start("Do it");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", "error_max_turns")]);
  });

  it("is started so it asks terminALL, never a hidden dialog, with the model and effort chosen for this run", async () => {
    const plain = claudeRun(async function* () { yield result("ok"); });
    await plain.run.start("Do it");
    const o = plain.sdk.options[0];
    expect(o).toMatchObject({ cwd: "/tmp", disallowedTools: ["AskUserQuestion"], includePartialMessages: false });
    expect(o.permissionMode).toBeUndefined();                       // the user's own default
    expect(o.canUseTool).toBeTypeOf("function");
    expect(o.spawnClaudeCodeProcess).toBeTypeOf("function");
    expect(o).not.toHaveProperty("model");                          // its own default
    const chosen = claudeRun(async function* () { yield result("ok"); });
    chosen.run.model = "claude-opus-5-5";                           // an agent's choice, for this run only
    chosen.run.effort = "high";
    await chosen.run.start("Do it");
    expect(chosen.sdk.options[0]).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
    const reading = claudeRun(async function* () { yield result("ok"); });
    reading.run.readOnly = true;                                      // a helper: none of the tools that edit files
    await reading.run.start("Review it");
    expect(reading.sdk.options[0].disallowedTools).toEqual(["AskUserQuestion", "Edit", "Write", "NotebookEdit", "Bash", "PowerShell",
      "Agent", "mcp__*"]);
  });

  it("runs inside the fence when it works without you, and says when a command asks to leave it", async () => {
    const plain = claudeRun(async function* () { yield result("ok"); });
    await plain.run.start("Do it");
    expect(plain.sdk.options[0]).not.toHaveProperty("sandbox");         // you answer what it asks
    const { run, ev, sdk } = claudeRun(async function* (_text, can) {
      await Promise.all([can("Bash", { command: "npm run e2e", dangerouslyDisableSandbox: true }, { signal: never }),
        can("SandboxNetworkAccess", { host: "example.com" }, { signal: never })]);
      yield result("");
    });
    run.fence = { write: ["/tmp/app-feature"] };
    await run.start("Do it");
    await waitUntil(() => ev.of("approval").length > 1);
    // its own reviewer settles what it may, a push and a pull request come to terminALL, and no command leaves the fence by itself
    expect(sdk.options[0]).toMatchObject({ permissionMode: "auto", sandbox: { enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false },
      settings: { permissions: { ask: expect.arrayContaining(["Bash(git push:*)", "Bash(gh pr:*)", "Read(~/.ssh/**)"]) } } });
    const files = (sdk.options[0].sandbox as { filesystem: { allowWrite: string[]; denyRead: string[] } }).filesystem;
    expect(files.allowWrite).toContain("/tmp/app-feature");
    expect(files.denyRead.filter((path) => "~/Library/Application Support/terminall/agent-worktrees/x".startsWith(path))).toEqual([]);  // where steps side by side work
    expect(ev.of("approval").map((a) => [a.kind, a.title, a.unfenced ?? false])).toEqual([["Bash", "Bash npm run e2e", true],
      ["SandboxNetworkAccess", "connect to example.com", false]]);
  });

  it("tells what its own reviewer turned down, and asks nobody", async () => {
    const { run, ev } = claudeRun(async function* () {
      yield { type: "system", subtype: "permission_denied", tool_name: "Bash", tool_use_id: "t1", decision_reason: "It sends a file out.", message: "Denied" };
      yield result("ok");
    });
    await run.start("Do it");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("activity").map((a) => a.text)).toContain("its reviewer turned down Bash: It sends a file out.");
    expect(ev.of("approval")).toEqual([]);
  });

  it("withdraws an approval it cancels, and shows a long change cut", async () => {
    const { run, ev } = claudeRun(async function* (_text, can) {
      const cancel = new AbortController();
      const asked = can("Write", { file_path: "/p/a.txt", content: "é".repeat(21_000) }, { signal: cancel.signal });
      setTimeout(() => cancel.abort(), 20);
      await asked;
      yield result("stopped");
    });
    await run.start("Do it");
    await waitUntil(() => ev.of("approval").length);
    const a = ev.of("approval")[0];
    expect(a.detail).toMatch(/^\/p\/a\.txt \(whole file\)\n\n/);
    expect(a.detail).toContain("\n… (1,023 more characters not shown)");
    await waitUntil(() => ev.of("resolved").length);
    expect(ev.of("resolved")).toEqual([resolved(a.id)]);
    expect(run.answer(a.id, true)).toBe(false);
  });
});

describe("what a run asks to do", () => {
  it("is shown whole, so what a long command does at its end can be read before you allow it", async () => {
    const command = `${"echo building\n".repeat(400)}rm -r old-build`;
    const { run, ev } = claudeRun(async function* (_text, can) { await can("Bash", { command, description: "Build" }, { signal: never }); yield result(""); });
    await run.start("Do it");
    await waitUntil(() => ev.of("approval").length);
    expect(ev.of("approval")[0].detail).toContain("rm -r old-build");
  });
});

describe("Codex in the background", () => {
  it("adds the developer's words to the turn under way, and to no other", async () => {
    const { run, server } = codexRun();
    await run.start("x");
    await settle();
    expect(await run.steer("Use the retry helper")).toBe(true);
    expect(server.sentFor("turn/steer")!.params).toEqual({ threadId: "t-1", expectedTurnId: "turn-1",
      input: [{ type: "text", text: "Use the retry helper", text_elements: [] }] });
    server.refuse.set("turn/steer", "this turn can't be steered");
    expect(await run.steer("And log it")).toBe(false);
  });

  it("starts its thread with the model an agent chose, and its turn with the effort, for that run only", async () => {
    const { run, server } = codexRun();
    run.model = "gpt-6.3-astra";
    run.effort = "high";
    await run.start("Do it");
    await settle();
    expect(server.sentFor("thread/start")!.params).toEqual({ cwd: "/code/app", approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "workspace-write", model: "gpt-6.3-astra" });
    expect(server.sentFor("turn/start")!.params).toMatchObject({ threadId: "t-1", input: [{ type: "text", text: "Do it" }], effort: "high" });
  });

  it("asks only for what its sandbox keeps from it when it works without you, and asks terminALL", async () => {
    const { run, server } = codexRun();
    run.fence = { write: [] };
    await run.start("Do it");
    await settle();
    expect(server.sentFor("thread/start")!.params).toMatchObject({ approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: "workspace-write" });
  });

  it("starts a read-only run in Codex's read-only sandbox", async () => {
    const { run, server } = codexRun();
    run.readOnly = true;
    await run.start("Review it");
    await settle();
    expect(server.sentFor("thread/start")!.params).toEqual({ cwd: "/code/app", approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "read-only" });
  });

  it("turns its messages into a run's events", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    expect(ev.of("started")).toEqual([started("t-1")]);
    server.say({ method: "item/started", params: { item: { id: "c1", type: "commandExecution", command: "/bin/zsh -lc 'npm test'" } } });
    server.say({ id: 0, method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'npm test'", reason: "needs network" } });
    const a = ev.of("approval")[0];
    expect([a.kind, a.title]).toEqual(["command", "run npm test"]);
    expect(a.detail).toBe("npm test\n\nWhy: needs network");
    expect(run.answer(a.id, true)).toBe(true);
    await settle();
    expect(server.sent.at(-1)).toEqual({ id: 0, result: { decision: "accept" } });

    server.say({ method: "item/started", params: { item: { type: "fileChange", id: "f1", changes: [{ path: "/code/app/src/a.py", kind: { type: "update" } }] } } });
    server.say({ id: 5, method: "item/fileChange/requestApproval", params: { itemId: "f1" } });
    const b = ev.of("approval")[1];
    expect([b.kind, b.title, b.detail]).toEqual(["file change", "change files: /code/app/src/a.py", "/code/app/src/a.py"]);
    expect(run.answer(b.id, false)).toBe(true);
    await settle();
    expect(server.sent.at(-1)!.result).toEqual({ decision: "decline" });

    server.say({ id: 7, method: "item/tool/requestUserInput", params: {} });
    await settle();
    expect(server.sent.at(-1)!.id).toBe(7);                                 // answered, not left waiting
    server.say({ method: "item/completed", params: { item: { id: "m1", type: "agentMessage", text: "Halfway." } } });
    server.say({ method: "item/completed", params: { item: { id: "m2", type: "agentMessage", text: "Report: all good." } } });
    server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "completed" } } });
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("message")).toEqual([message("Halfway."), message("Report: all good.")]);
    expect(ev.of("finished")).toEqual([finished(true, "Report: all good.", "")]);
    expect(ev.of("activity").map((e) => e.text)).toEqual(["Command: npm test", "Edit: Changed src/a.py"]);
  });

  it("finishes an interrupted turn without an answer", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "interrupted" } } });
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", "The turn was interrupted.")]);
  });

  it("that refuses to start says why, and starts nothing", async () => {
    const { run, ev, server } = codexRun();
    server.refuse.set("thread/start", "the folder is gone");
    await expect(run.start("Do it")).rejects.toThrow("the folder is gone");
    expect(ev.events).toEqual([]);
  });

  it("withdraws an approval the server resolved itself", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ id: "p1", method: "item/commandExecution/requestApproval", params: { command: "git push" } });
    const a = ev.of("approval")[0];
    server.say({ method: "serverRequest/resolved", params: { requestId: "p1" } });
    expect(ev.of("resolved")).toEqual([resolved(a.id)]);
    expect(run.answer(a.id, true)).toBe(false);
  });
});

describe("what auto mode reads from a run's approvals", () => {
  const ROOT = "/Users/me/work/app";
  const PATHS = { home: "/Users/me", realpath: (p: string) => realpath(p) };

  async function claudeAsks(tool: string, input: Record<string, unknown>): Promise<string> {
    const { run, ev } = claudeRun(async function* (_t, can) { await can(tool, input, { signal: never }); yield result(""); }, ROOT);
    await run.start("x");
    await waitUntil(() => ev.of("approval").length);
    const a = ev.of("approval")[0];
    return check(a.kind, a.title, a.detail, ROOT, PATHS, a);
  }

  async function codexAsks(request: Record<string, unknown>, change?: Record<string, unknown>): Promise<string> {
    const { run, ev, server } = codexRun(ROOT);
    await run.start("x");
    await settle();
    if (change) server.say({ method: "item/started", params: { item: change } });
    server.say(request);
    const a = ev.of("approval")[0];
    return check(a.kind, a.title, a.detail, ROOT, PATHS, a);
  }

  it("stops what is risky and allows the rest, whichever agent asks", async () => {
    expect(await claudeAsks("Bash", { command: "rm -rf ../shared" })).toBe("it deletes files");
    expect(await claudeAsks("Bash", { command: "rm -rf build" })).toBe("");                  // inside the project
    expect(await claudeAsks("Bash", { command: "npm test" })).toBe("");
    expect(await claudeAsks("Write", { file_path: `${ROOT}/.env`, content: "X=1" })).toBe("it changes a file that may hold secrets");
    expect(await claudeAsks("Edit", { file_path: `${ROOT}/src/a.ts`, old_string: "a", new_string: "b" })).toBe("");
    expect(await codexAsks({ id: 1, method: "item/commandExecution/requestApproval", params: { command: "/bin/zsh -lc 'git push origin main'" } }))
      .toBe("it pushes to a remote");
    const rm = (cwd: string) => ({ id: 3, method: "item/commandExecution/requestApproval", params: { command: "rm -rf build", cwd } });
    expect(await codexAsks(rm(`${ROOT}/src`))).toBe("");
    expect(await codexAsks(rm("/Users/me/other"))).toBe("it deletes files");     // placed in the folder it runs in
    const long = `rm -rf build && ${"echo checking; ".repeat(400)}rm -rf /`;
    expect(await claudeAsks("Bash", { command: long })).toBe("it deletes files");  // read whole, not as the card shows it
    const change = (path: string) => ({ type: "fileChange", id: "f1", changes: [{ path, kind: { type: "update" } }] });
    const fileRequest = { id: 2, method: "item/fileChange/requestApproval", params: { itemId: "f1" } };
    expect(await codexAsks(fileRequest, change("/etc/hosts"))).toBe("it changes a file outside the project");
    expect(await codexAsks(fileRequest, change(`${ROOT}/src/a.ts`))).toBe("");
  });
});

describe("a run's agent process", () => {
  const children: ChildProcess[] = [];
  const calls: Record<string, unknown>[] = [];
  afterEach(() => {
    for (const child of children.splice(0)) if (child.pid) end(-child.pid);
    calls.length = 0;
  });
  const system: RunSystem = { ...realSystem(), watchdog: () => undefined, env: () => ({ PATH: process.env.PATH ?? "", ONLY: "this" }),
    spawn: (command, args, options) => {
      calls.push(options as Record<string, unknown>);
      const child = spawn(command, args, options);
      children.push(child);
      return child;
    } };

  it("isn't started in a folder that is gone", async () => {
    const run = new DriverRun("/no/such/folder", new Recorder().sink, system, codexAgent(process.execPath));
    await expect(run.start("x")).rejects.toThrow(RunError);
    await expect(run.start("x")).rejects.toThrow("doesn't exist");
    expect(calls).toEqual([]);
  });

  it("that fails right after starting ends the run once it has exited, without a RunError", async () => {
    const root = realpath(mkdtempSync(join(tmpdir(), "terminall-run-")));
    const ev = new Recorder();
    let exitedFirst = false;
    const run: DriverRun = new DriverRun(root, (e) => {
      if (e.type === "finished") exitedFirst = !!run.proc && (run.proc.exitCode !== null || run.proc.signalCode !== null);
      ev.sink(e);
    }, system, codexAgent(process.execPath));             // "node app-server": there is no such script, so it exits
    await run.start("Do it");
    await waitUntil(() => ev.of("finished").length);
    expect(calls[0]).toMatchObject({ cwd: root, detached: true, env: { ONLY: "this" } });
    expect(ev.of("finished")).toHaveLength(1);
    expect(ev.of("finished")[0].ok).toBe(false);
    expect(exitedFirst).toBe(true);
  });

  it("is started by the run in the project folder, in a session of its own, and ended with it", async () => {
    const root = realpath(process.cwd());
    const { run, ev, sdk } = claudeRun(async function* () { yield result("never"); }, root, system);
    const original = sdk.start;
    sdk.start = (params) => {
      const spawnAgent = params.options.spawnClaudeCodeProcess as (o: { command: string; args: string[]; env: Record<string, string> }) => ChildProcess;
      spawnAgent({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 60000)"], env: params.options.env as Record<string, string> });
      return original({ ...params, prompt: (async function* () { await new Promise(() => undefined); })() });
    };
    await run.start("Do it");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ cwd: root, detached: true, env: { ONLY: "this" } });
    const proc = run.proc!;
    await run.stop();
    expect(proc.exitCode !== null || proc.signalCode !== null).toBe(true);
    expect(ev.of("finished")).toEqual([finished(false, "", "Stopped.")]);
    expect(run.leftover()).toEqual([]);
  });
});

describe("a run whose agent needs signing in again", () => {
  const SIGNED_OUT = { codex: "Codex sign-in expired. Sign in again.", claude: "Claude Code sign-in expired. Sign in again.",
    grok: "Grok sign-in expired. Sign in again." };

  function grokRun() {
    const server = codexServer();
    server.results.initialize = { protocolVersion: 1 };
    server.results["session/new"] = { sessionId: "gs-1" };
    const ev = new Recorder();
    const run = new DriverRun("/code/app", ev.sink, NO_SYSTEM, { name: "grok", binary: "grok", driver: () => grokEngine(() => server.wire) });
    return { run, ev, server };
  }

  it("refuses to start with Codex's sign-in marked, from its structured error, and starts nothing", async () => {
    const { run, ev, server } = codexRun();
    server.refuse.set("thread/start", { code: -32603, message: "unexpected status 401: token sk-abc123", data: { codexErrorInfo: "unauthorized" } });
    const error = await run.start("Do it").then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(RunError);
    expect(error).toMatchObject({ message: SIGNED_OUT.codex, signIn: "codex" });
    expect(String((error as Error).message)).not.toContain("sk-abc123");
    expect(ev.events).toEqual([]);
  });

  it("refuses to start with Grok's sign-in marked when its agent asks to authenticate", async () => {
    const { run, server } = grokRun();
    server.refuse.set("session/new", { code: -32000, message: "Authentication required" });
    await expect(run.start("Do it")).rejects.toMatchObject({ message: SIGNED_OUT.grok, signIn: "grok" });
  });

  it("keeps the marker when the turn then ends with a generic error", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ method: "error", params: { error: { message: "Your refresh token has expired.", codexErrorInfo: "unauthorized" }, willRetry: false } });
    server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "failed", error: { message: "stream disconnected" } } } });
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.codex, [], false, "codex")]);
  });

  it("marks a turn whose own error is a 401", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "failed",
      error: { message: "unexpected status 401 Unauthorized", codexErrorInfo: { responseStreamConnectionFailed: { httpStatusCode: 401 } } } } } });
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.codex, [], false, "codex")]);
  });

  it("marks a Grok turn its agent refused for its sign-in", async () => {
    const { run, ev, server } = grokRun();
    server.refuse.set("session/prompt", { code: -32000, message: "Authentication required" });
    await run.start("Do it");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.grok, [], false, "grok")]);
  });

  it("marks an agent that exits saying it isn't signed in, without its own words", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.gone("Error: not logged in for account ada@example.com, run codex login");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.codex, [], false, "codex")]);
  });

  it("marks Claude Code's authentication failure and its expired token", async () => {
    const turn = claudeRun(async function* () {
      yield { ...assistant({ type: "text", text: "Invalid API key · Please run /login" }), error: "authentication_failed" };
      yield { type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login" };
    });
    await turn.run.start("Do it");
    await waitUntil(() => turn.ev.of("finished").length);
    expect(turn.ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.claude, [], false, "claude")]);

    // eslint-disable-next-line require-yield
    const thrown = claudeRun(async function* () { throw new Error("OAuth token has expired. Please obtain a new token."); });
    await thrown.run.start("Do it");
    await waitUntil(() => thrown.ev.of("finished").length);
    expect(thrown.ev.of("finished")).toEqual([finished(false, "", SIGNED_OUT.claude, [], false, "claude")]);
  });

  it("marks a Codex turn its plan refused", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "failed", error: { message: "No more for now.", codexErrorInfo: "usageLimitExceeded" } } } });
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")[0]).toMatchObject({ ok: false, limited: true, error: "No more for now." });
  });

  it("doesn't mark a retried 401, a usage limit or a tool's own sign-in", async () => {
    const retried = codexRun();
    await retried.run.start("Do it");
    await settle();
    retried.server.say({ method: "error", params: { error: { message: "401 Unauthorized", codexErrorInfo: "unauthorized" }, willRetry: true } });
    retried.server.say({ method: "turn/completed", params: { turn: { id: "turn-1", status: "failed",
      error: { message: "You've hit your usage limit (429).", codexErrorInfo: "usageLimitExceeded" } } } });
    await waitUntil(() => retried.ev.of("finished").length);
    expect(retried.ev.of("finished")[0]).not.toHaveProperty("signIn");
    expect(retried.ev.of("finished")[0].error).toContain("usage limit");

    const tool = claudeRun(async function* () {
      yield { type: "result", subtype: "success", is_error: true, result: "The github MCP server failed: 401 Unauthorized" };
    });
    await tool.run.start("Do it");
    await waitUntil(() => tool.ev.of("finished").length);
    expect(tool.ev.of("finished")[0]).not.toHaveProperty("signIn");
  });

  it("isn't marked when you stop it, even after its sign-in failed", async () => {
    const { run, ev, server } = codexRun();
    await run.start("Do it");
    await settle();
    server.say({ method: "error", params: { error: { message: "Your session has expired" }, willRetry: false } });
    await settle();
    await run.stop();
    expect(ev.of("finished")).toEqual([finished(false, "", "Stopped.")]);
  });
});

