// Each agent's protocol turned into the same events, the runner, and the runs that start nothing. No agent is
// started: adapters are fed messages by hand, and what they would write is kept instead.
import { describe, expect, it } from "vitest";
import { READ_ONLY_RULE } from "../types";
import { ClaudeRun } from "./claude";
import { CodexRun } from "./codex";
import { activity, approval, finished, message, resolved, started, type EventSink } from "./events";
import { REPORT_CLOSE, REPORT_OPEN } from "../protocol";
import { DemoRun, FakeRun, simReport, type Schedule } from "./fake";
import type { ProcessRun, RunSystem } from "./processRun";
import { agentRunner, demoRunner, Runner } from "./runner";
import { NO_SYSTEM, Recorder } from "./testing";

type Adapter = new (root: string, onEvent: EventSink, system: RunSystem) => ProcessRun;

/** A run of `cls` with no process behind it: what it sends is kept in `sent`. */
function adapter(cls: Adapter, root = "/tmp") {
  const ev = new Recorder();
  const run = new cls(root, ev.sink, NO_SYSTEM);
  const sent: Record<string, any>[] = [];
  run.send = (m) => {
    sent.push(m as Record<string, any>);
  };
  return { run, ev, sent, last: () => sent[sent.length - 1] };
}

describe("Claude Code in the background", () => {
  it("turns its messages into the shared events", () => {
    const { run, ev, sent, last } = adapter(ClaudeRun);
    run.begin("Do it");
    expect(last()).toEqual({ type: "user", message: { role: "user", content: "Do it" } });
    run.handle({ type: "system", subtype: "init", session_id: "s-1" });
    run.handle({ type: "assistant", message: { content: [
      { type: "text", text: "Looking." },
      { type: "tool_use", name: "Bash", input: { command: "ls", description: "List files" } }] } });
    run.handle({ type: "control_request", request_id: "r1", request: {
      subtype: "can_use_tool", tool_name: "Bash", input: { command: "npm test" }, description: "Run tests" } });
    expect(ev.of("started")).toEqual([started("s-1")]);
    expect(ev.of("message")).toEqual([message("Looking.")]);
    expect(ev.of("activity")).toEqual([activity("Bash List files")]);
    const a = ev.of("approval")[0];
    expect([a.id, a.kind, a.title]).toEqual(["r1", "Bash", "Run tests"]);
    expect(a.detail).toContain("npm test");

    expect(run.answer("r1", true)).toBe(true);
    expect(run.answer("r1", true)).toBe(false);                     // once
    expect(last()).toEqual({ type: "control_response", response: { subtype: "success", request_id: "r1",
      response: { behavior: "allow", updatedInput: { command: "npm test" } } } });
    run.handle({ type: "control_request", request_id: "r2", request: {
      subtype: "can_use_tool", tool_name: "Edit", input: { file_path: "/p/a.py", old_string: "x = 1", new_string: "x = 2" } } });
    expect(ev.of("approval")[1].detail).toContain("- x = 1");
    expect(ev.of("approval")[1].detail).toContain("+ x = 2");
    expect(run.answer("r2", false)).toBe(true);
    expect(last().response.response.behavior).toBe("deny");
    expect(ev.of("resolved")).toEqual([resolved("r1"), resolved("r2")]);

    run.handle({ type: "control_request", request_id: "r3", request: { subtype: "hook_callback" } });
    expect(last().response.subtype).toBe("error");                // refused, never left waiting
    run.handle({ type: "result", subtype: "success", is_error: false, result: " All done. " });
    expect(ev.of("finished")).toEqual([finished(true, "All done.", "")]);
    expect(sent.length).toBe(4);
  });

  it("keeps running while a task it started in the background works", () => {
    const { run, ev } = adapter(ClaudeRun);
    run.handle({ type: "system", subtype: "init", session_id: "s-1" });
    run.handle({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1" }] });
    run.handle({ type: "result", subtype: "success", is_error: false, result: "It runs; I'll answer when done." });
    expect(ev.of("finished")).toEqual([]);
    expect(ev.of("activity").at(-1)!.text).toContain("background task");
    run.handle({ type: "system", subtype: "background_tasks_changed", tasks: [] });
    run.handle({ type: "system", subtype: "init", session_id: "s-1" });         // its next turn: not a new run
    run.handle({ type: "result", subtype: "success", is_error: false, result: "done" });
    expect(ev.of("finished")).toEqual([finished(true, "done", "")]);
    expect(ev.of("started")).toEqual([started("s-1")]);
  });

  it("finishes a failed turn without an answer", () => {
    const { run, ev } = adapter(ClaudeRun);
    run.handle({ type: "result", subtype: "error_max_turns", is_error: true });
    expect(ev.of("finished")).toEqual([finished(false, "", "error_max_turns")]);
  });

  it("is started so it asks terminALL, never a hidden dialog", () => {
    const argv = new ClaudeRun("/tmp", new Recorder().sink, NO_SYSTEM).argv("claude");
    expect(argv[argv.indexOf("--permission-prompt-tool") + 1]).toBe("stdio");
    expect(argv[argv.indexOf("--disallowedTools") + 1]).toBe("AskUserQuestion");
    expect(argv).not.toContain("--dangerously-skip-permissions");
    expect(argv).not.toContain("--permission-mode");
    expect(argv).not.toContain("--model");                          // its own default
    const chosen = new ClaudeRun("/tmp", new Recorder().sink, NO_SYSTEM);
    chosen.model = "claude-opus-5-5";                               // an agent's choice, for this run only
    chosen.effort = "high";
    expect(chosen.argv("claude").slice(-4)).toEqual(["--model", "claude-opus-5-5", "--effort", "high"]);
  });

  it("withdraws an approval it cancels, and shows a long change cut", () => {
    const { run, ev } = adapter(ClaudeRun);
    run.handle({ type: "control_request", request_id: "r1", request: {
      subtype: "can_use_tool", tool_name: "Write", input: { file_path: "/p/a.txt", content: "é".repeat(5000) } } });
    expect(ev.of("approval")[0].detail).toMatch(/^\/p\/a\.txt \(whole file\)\n\n/);
    expect(ev.of("approval")[0].detail).toContain("\n… (1,023 more characters not shown)");
    run.handle({ type: "control_cancel_request", request_id: "r1" });
    expect(ev.of("resolved")).toEqual([resolved("r1")]);
    expect(run.answer("r1", true)).toBe(false);
  });
});

describe("Codex in the background", () => {
  it("starts its thread with the model an agent chose, for that run only", () => {
    const { run, last } = adapter(CodexRun, "/code/app");
    run.model = "gpt-6.3-astra";
    run.effort = "high";
    run.begin("Do it");
    run.handle({ id: 1, result: {} });
    expect(last().params).toEqual({ cwd: "/code/app", approvalPolicy: "untrusted", sandbox: "workspace-write", model: "gpt-6.3-astra" });
    run.handle({ id: 2, result: { thread: { id: "t-1" } } });
    expect(last().params).toEqual({ threadId: "t-1", input: [{ type: "text", text: "Do it" }], effort: "high" });   // high, not its low default
  });

  it("turns its messages into the shared events", () => {
    const { run, ev, sent, last } = adapter(CodexRun, "/code/app");
    run.begin("Do it");
    expect(last().method).toBe("initialize");
    run.handle({ id: 1, result: {} });
    expect(sent.at(-2)).toEqual({ jsonrpc: "2.0", method: "initialized" });
    expect(last().method).toBe("thread/start");
    expect(last().params).toEqual({ cwd: "/code/app", approvalPolicy: "untrusted", sandbox: "workspace-write" });
    run.handle({ id: 2, result: { thread: { id: "t-1" } } });
    expect(ev.of("started")).toEqual([started("t-1")]);
    expect(last().method).toBe("turn/start");
    expect(last().params).toEqual({ threadId: "t-1", input: [{ type: "text", text: "Do it" }] });

    run.handle({ method: "item/started", params: { item: { type: "commandExecution", command: "npm test" } } });
    run.handle({ method: "item/commandExecution/requestApproval", id: 0, params: { command: "npm test", reason: "needs network" } });
    const a = ev.of("approval")[0];
    expect([a.id, a.kind, a.title]).toEqual(["0", "command", "run npm test"]);
    expect(a.detail).toContain("needs network");
    expect(run.answer("0", true)).toBe(true);
    expect(last()).toEqual({ jsonrpc: "2.0", id: 0, result: { decision: "accept" } });

    run.handle({ method: "item/started", params: { item: { type: "fileChange", id: "f1", changes: [{ path: "src/a.py" }] } } });
    run.handle({ method: "item/fileChange/requestApproval", id: 5, params: { itemId: "f1" } });
    expect(ev.of("approval")[1].title).toBe("change files: src/a.py");
    expect(run.answer("5", false)).toBe(true);
    expect(last().result).toEqual({ decision: "decline" });
    run.handle({ method: "execCommandApproval", id: 6, params: { command: ["git", "push"] } });
    expect(run.answer("6", false)).toBe(true);
    expect(last().result).toEqual({ decision: "denied" });                    // the older names

    run.handle({ method: "item/tool/requestUserInput", id: 7, params: {} });
    expect(last().id).toBe(7);
    expect(last()).toHaveProperty("error");                                 // refused, not left waiting
    run.handle({ method: "item/completed", params: { item: { type: "agentMessage", text: "Halfway." } } });
    run.handle({ method: "turn/completed", params: { turn: { status: "completed", items: [
      { type: "agentMessage", text: "Report: all good." }] } } });
    expect(ev.of("message")).toEqual([message("Halfway.")]);
    expect(ev.of("finished")).toEqual([finished(true, "Report: all good.", "")]);
    expect(ev.of("activity").map((e) => e.text)).toEqual(["runs npm test", "edits src/a.py"]);
  });

  it("finishes an interrupted turn and a refused request without an answer", () => {
    let { run, ev } = adapter(CodexRun);
    run.handle({ method: "turn/completed", params: { turn: { status: "interrupted", items: [] } } });
    expect(ev.of("finished")).toEqual([finished(false, "", "the turn interrupted")]);
    ({ run, ev } = adapter(CodexRun));
    run.begin("x");
    run.handle({ id: 1, error: { message: "not logged in" } });
    expect(ev.of("finished")[0].ok).toBe(false);
    expect(ev.of("finished")[0].error).toContain("not logged in");
  });

  it("withdraws an approval the server resolved itself", () => {
    const { run, ev } = adapter(CodexRun);
    run.handle({ method: "applyPatchApproval", id: "p1", params: { grantRoot: "/code/app" } });
    expect(ev.of("approval")).toEqual([approval("p1", "file change", "change files: /code/app", "/code/app")]);
    run.handle({ method: "serverRequest/resolved", params: { requestId: "p1" } });
    expect(ev.of("resolved")).toEqual([resolved("p1")]);
    expect(run.answer("p1", true)).toBe(false);
  });
});

describe("the runner", () => {
  it("offers only installed agents, and creates only the ones it knows", () => {
    const r = agentRunner(NO_SYSTEM, { installed: (agent) => agent === "codex" });
    expect(r.available()).toEqual(["codex"]);
    expect(r.create("claude", "/tmp", new Recorder().sink)).toBeInstanceOf(ClaudeRun);
    expect(() => r.create("other", "/tmp", new Recorder().sink)).toThrow("other can't run in the background.");
  });

  it("reuses what is installed for a minute", () => {
    let now = 0;
    let asked = 0;
    const r = new Runner(new Map([["claude", (root: string, sink: EventSink) => new FakeRun(root, sink)]]),
      () => (asked += 1) > 0, () => now);
    r.available();
    now = 59;
    r.available();
    expect(asked).toBe(1);
    now = 61;
    r.available();
    expect(asked).toBe(2);
  });
});

describe("runs that start nothing", () => {
  it("a fake run reports what a test pushes, answers once, and finishes once", async () => {
    const ev = new Recorder();
    const run = new FakeRun("/tmp", ev.sink, "codex");
    await run.start("Do it");
    run.emit(approval("a1", "command", "run ls"));
    expect(run.answer("a1", true)).toBe(true);
    expect(run.answer("a1", true)).toBe(false);
    run.left = [42];
    await run.stop();
    run.emit(finished(true, "late"));
    expect(ev.of("finished")).toEqual([finished(false, "", "Stopped.", [42], false)]);
    expect([run.prompt, run.answers, run.leftover()]).toEqual(["Do it", [["a1", true]], [42]]);
  });

  it("a demo run reads around, asks once, and answers as the user decided", async () => {
    const pending: [number, () => void][] = [];
    const schedule: Schedule = (seconds, fn) => pending.push([seconds, fn]);
    const flush = () => pending.splice(0).sort((a, b) => a[0] - b[0]).forEach(([, fn]) => fn());
    const ev = new Recorder();
    const run = new DemoRun("/tmp", ev.sink, "claude", { schedule, report: (_p, summary) => ` [${summary}]` });
    await run.start(`Plan it. ${READ_ONLY_RULE}`);
    flush();
    expect(ev.events.map((e) => e.type)).toEqual(["started", "activity", "message", "approval"]);
    expect(run.answer("demo-1", true)).toBe(true);
    flush();
    expect(ev.of("finished")[0].answer).toMatch(/^Plan \(demo\): .* \[Wrote the plan \(demo\)\.\]$/);
  });

  it("a demo step that asks for a report ends with one", async () => {
    const pending: (() => void)[] = [];
    const ev = new Recorder();
    const run = demoRunner({ schedule: (_s, fn) => pending.push(fn) }).create("claude", "/tmp", ev.sink);
    await run.start(`Do it. ${REPORT_OPEN}`);
    pending.splice(0).forEach((fn) => fn());
    expect(run.answer("demo-1", false)).toBe(true);
    pending.splice(0).forEach((fn) => fn());
    const answer = ev.of("finished")[0].answer;
    const block = answer.slice(answer.indexOf(REPORT_OPEN) + REPORT_OPEN.length, answer.indexOf(REPORT_CLOSE));
    expect(JSON.parse(block)).toEqual({ status: "done", summary: "Made the change; the tests weren't run (demo).",
      changes: [], checks: ["Nothing was run \u2014 this is the demo."], questions: [] });
    expect(simReport("no report asked", "x")).toBe("");
  });

  it("a stopped demo run says nothing more", async () => {
    const pending: (() => void)[] = [];
    const ev = new Recorder();
    const run = demoRunner({ schedule: (_s, fn) => pending.push(fn) }).create("codex", "/tmp", ev.sink);
    await run.start("Do it");
    await run.stop();
    pending.forEach((fn) => fn());
    expect(ev.events).toEqual([finished(false, "", "Stopped.")]);
  });
});
