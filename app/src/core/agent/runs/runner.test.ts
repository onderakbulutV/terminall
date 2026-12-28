// The runner, and the runs that start nothing.
import { describe, expect, it } from "vitest";
import { READ_ONLY_RULE } from "../types";
import { DriverRun } from "./driverRun";
import { approval, finished, message, resolved, started, type EventSink } from "./events";
import { REPORT_CLOSE, REPORT_OPEN } from "../protocol";
import { DemoRun, FakeRun, simReport, type Schedule } from "./fake";
import { fakeGrok } from "../../drivers/grok/fakeGrok";
import { grokEngine } from "../../drivers/grok/grokEngine";
import { grokWire } from "../../drivers/grok/grokWire";
import { agentRunner, BINARIES, demoRunner, Runner } from "./runner";
import { NO_SYSTEM, Recorder, waitUntil } from "./testing";

describe("the runner", () => {
  it("offers only installed agents, and creates only the ones it knows", () => {
    const r = agentRunner(NO_SYSTEM, { installed: (agent) => agent === "codex" });
    expect(r.available()).toEqual(["codex"]);
    expect(r.create("claude", "/tmp", new Recorder().sink)).toBeInstanceOf(DriverRun);
    expect(() => r.create("other", "/tmp", new Recorder().sink)).toThrow("other can't run in the background.");
  });

  it("offers an agent whose executable is there", () => {
    expect(agentRunner(NO_SYSTEM, { executables: { claude: "", codex: "/no/such/codex", grok: "" } }).available()).toEqual([]);
    expect(agentRunner(NO_SYSTEM, { executables: { claude: "/no/such/claude", codex: process.execPath, grok: "" } }).available())
      .toEqual(["codex"]);
  });

  it("offers an installed Grok after Claude Code and Codex, and runs it like them", () => {
    const r = agentRunner(NO_SYSTEM, { executables: { claude: process.execPath, codex: process.execPath, grok: process.execPath } });
    expect(r.available()).toEqual(["claude", "codex", "grok"]);
    const run = r.create("grok", "/tmp", new Recorder().sink, "grok-code-fast-1");
    expect(run).toBeInstanceOf(DriverRun);
    expect([run.agent, run.model]).toEqual(["grok", "grok-code-fast-1"]);
  });

  it("runs a Grok card in the background: its steps, an approval, and its answer", async () => {
    const grok = fakeGrok();
    const ev = new Recorder();
    const run = new DriverRun("/code/app", ev.sink, NO_SYSTEM, { name: "grok", binary: "grok", driver: () => grokEngine(grokWire("grok", grok.start)) });
    run.model = "grok-code-fast-1";
    await run.start("run the tests");
    await waitUntil(() => ev.of("approval").length === 1);
    expect(grok.started[0]).toEqual({ command: "grok", args: ["--permission-mode", "default", "agent", "--model", "grok-code-fast-1", "stdio"], cwd: "/code/app" });
    expect(ev.of("started")).toEqual([started("gs-1")]);
    expect(ev.of("activity").map((e) => e.text)).toEqual(["Command: npm test"]);
    const a = ev.of("approval")[0];
    expect([a.kind, a.title]).toEqual(["command", "run npm test"]);
    expect(run.answer(a.id, true)).toBe(true);
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("resolved")).toEqual([resolved(a.id)]);
    expect(ev.of("message")).toEqual([message("Let me check."), message("grok: run the tests")]);
    expect(ev.of("finished")).toEqual([finished(true, "grok: run the tests", "")]);
    expect(grok.killed()).toBe(1);                       // its process ends with the run
  });

  it("leaves a missing Grok out, whether Codex is there or not", () => {
    expect(agentRunner(NO_SYSTEM, { executables: { claude: process.execPath, codex: process.execPath, grok: "" } }).available())
      .toEqual(["claude", "codex"]);
    expect(agentRunner(NO_SYSTEM, { executables: { claude: process.execPath, codex: process.execPath, grok: "/no/such/grok" } }).available())
      .toEqual(["claude", "codex"]);
    const lookedUp = agentRunner({ ...NO_SYSTEM, findCli: (name) => (name === "codex" ? process.execPath : null) });
    expect(lookedUp.available()).toEqual(["codex"]);
  });

  it("finds Grok on PATH when no executables are given", () => {
    const r = agentRunner({ ...NO_SYSTEM, findCli: (name) => (name === "grok" ? process.execPath : null) });
    expect(r.available()).toEqual(["grok"]);
  });

  it("offers every agent in the demo, Grok too, each as a short scripted run", () => {
    const r = demoRunner({ schedule: () => {} });
    expect(Object.keys(BINARIES)).toEqual(["claude", "codex", "grok"]);
    expect(r.available()).toEqual(["claude", "codex", "grok"]);
    const run = r.create("grok", "/tmp", new Recorder().sink);
    expect(run).toBeInstanceOf(DemoRun);
    expect(run.agent).toBe("grok");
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
