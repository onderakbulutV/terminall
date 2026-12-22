import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { AgentEvent, DriverFactory } from "@shared/agentHost";
import { claudeEngine } from "./claude/claudeEngine";
import { fakeClaude } from "./claude/fakeClaude";
import { codexEngine } from "./codex/codexEngine";
import { fakeCodexServer } from "./codex/fakeCodexServer";
import { fakeGrok } from "./grok/fakeGrok";
import { grokEngine } from "./grok/grokEngine";
import { grokWire } from "./grok/grokWire";

// Every driver passes the same checks: a new agent is a new driver that passes them too.
// Claude Code and Codex also tell how much of the plan's usage window is used.
const USAGE: [string, () => DriverFactory, string][] = [
  ["Claude Code", () => claudeEngine(async () => fakeClaude().start), "claude five_hour 91 warning"],
  ["Codex", () => codexEngine(fakeCodexServer().open), "codex 5h 91 warning"],
];

const DRIVERS: [string, () => DriverFactory][] = [
  ["Claude Code", () => claudeEngine(async () => fakeClaude().start)],
  ["Codex", () => codexEngine(fakeCodexServer().open)],
  ["Grok", () => grokEngine(grokWire("grok", fakeGrok().start))],
];

const settle = () => new Promise((r) => setTimeout(r, 20));

async function open(make: () => DriverFactory) {
  const events: AgentEvent[] = [];
  const driver = await make()({ cwd: tmpdir() }, { root: realpathSync(tmpdir()), emit: (e) => events.push(e) });
  await settle();
  const since = (n: number) => events.slice(n);
  const permission = () => events.find((e): e is Extract<AgentEvent, { type: "permission" }> => e.type === "permission");
  return { driver, events, since, permission };
}

describe.each(DRIVERS)("the %s driver", (_name, make) => {
  it("names its session, answers a message and gives the turn back", async () => {
    const { driver, events } = await open(make);
    expect(events.find((e) => e.type === "session")).toMatchObject({ sessionId: expect.any(String) });
    driver.send("hello");
    await settle();
    const replies = events.filter((e) => e.type === "reply" || e.type === "reply.delta");
    expect(replies.map((e) => ("text" in e ? e.text : "")).join(" ")).toContain("hello");
    expect(events.at(-1)).toMatchObject({ type: "turn.done", status: "completed", answer: expect.stringContaining("hello") });
  });

  it("asks before a tool runs, and goes on as you answer", async () => {
    for (const allow of [true, false]) {
      const { driver, events, permission } = await open(make);
      driver.send("run the tests");
      await settle();
      const asked = permission();
      expect(asked).toMatchObject({ id: expect.any(String), tool: expect.any(String), summary: expect.any(String) });
      expect(["command", "files", "tool"]).toContain(asked!.action.kind);   // what it asks, for a host to check
      driver.answer(asked!.id, allow);
      await settle();
      expect(events).toContainEqual({ type: "permission.answered", id: asked!.id, allowed: allow });
      expect(events.at(-1)).toMatchObject({ type: "turn.done", status: "completed" });
    }
  });

  it("withdraws an open question when stopped", async () => {
    const { driver, events, permission } = await open(make);
    driver.send("run the tests");
    await settle();
    await driver.interrupt();
    expect(events).toContainEqual({ type: "permission.answered", id: permission()!.id, allowed: false });
  });

  it("sends only plain data, so its events can cross a process boundary", async () => {
    const { driver, events } = await open(make);
    driver.send("hello");
    await settle();
    expect(JSON.parse(JSON.stringify(events))).toEqual(events);
  });

  it("ends when closed", async () => {
    const { driver, events } = await open(make);
    driver.close();
    await settle();
    expect(events.at(-1)).toEqual({ type: "ended" });
  });
});

describe.each(USAGE)("the %s driver's usage", (_name, make, said) => {
  it("tells how much of the plan's window is used, outside the conversation", async () => {
    const { driver, events } = await open(make);
    driver.send("busy now");
    await settle();
    const usage = events.filter((e): e is Extract<AgentEvent, { type: "usage" }> => e.type === "usage");
    expect(usage.map((e) => `${e.provider} ${e.window} ${e.usedPercent} ${e.status}`)).toEqual([said]);
    expect(usage[0].resetsAt).toBe(1_800_000_000);
    expect(events.at(-1)).toMatchObject({ type: "turn.done", status: "completed" });
  });
});
