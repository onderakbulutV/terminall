// The Grok driver against a stand-in agent process: no real grok runs.
import { describe, expect, it } from "vitest";
import type { AgentEvent, DriverStart } from "@shared/agentHost";
import { check } from "../../agent/safety";
import { describe as approvalOf } from "../../agent/runs/approvals";
import { fakeGrok } from "./fakeGrok";
import { GrokReader } from "./grokReader";
import { ACP_VERSION, grokEngine } from "./grokEngine";
import { grokArgs, grokWire } from "./grokWire";

const ROOT = "/code/app";
const settle = () => new Promise((r) => setTimeout(r, 30));

async function open(start: Partial<DriverStart> = {}) {
  const grok = fakeGrok();
  const events: AgentEvent[] = [];
  const driver = await grokEngine(grokWire("/usr/local/bin/grok", grok.start), "2.2.0")({ cwd: ROOT, ...start }, { root: ROOT, emit: (e) => events.push(e) });
  const of = <T extends AgentEvent["type"]>(type: T) => events.filter((e): e is Extract<AgentEvent, { type: T }> => e.type === type);
  const sent = (method: string) => grok.received.filter((m) => m.method === method);
  return { grok, driver, events, of, sent };
}

describe("the Grok driver", () => {
  it("starts grok's agent in the folder, without automatic approval, and opens a session", async () => {
    const { grok, of, sent } = await open();
    expect(grok.started).toEqual([{ command: "/usr/local/bin/grok", args: ["--permission-mode", "default", "agent", "stdio"], cwd: ROOT }]);
    expect(sent("initialize")[0]).toMatchObject({ jsonrpc: "2.0", params: { protocolVersion: ACP_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "terminall", version: "2.2.0" } } });
    expect(sent("session/new")[0].params).toEqual({ cwd: ROOT, mcpServers: [], _meta: { yoloMode: false } });
    expect(of("session")).toEqual([{ type: "session", sessionId: "gs-1" }]);
  });

  it("passes the chosen model on its command line", async () => {
    expect(grokArgs("")).toEqual(["--permission-mode", "default", "agent", "stdio"]);
    const { grok, of } = await open({ model: "grok-code-fast-1" });
    expect(grok.started[0].args).toEqual(["--permission-mode", "default", "agent", "--model", "grok-code-fast-1", "stdio"]);
    expect(of("session")[0].model).toBe("grok-code-fast-1");
  });

  it("streams its reply in pieces, then gives the whole reply as the turn's answer", async () => {
    const { driver, events, of, sent } = await open();
    driver.send("hello");
    await settle();
    expect(sent("session/prompt")[0].params).toEqual({ sessionId: "gs-1", prompt: [{ type: "text", text: "hello" }] });
    expect(of("reply.delta").map((e) => [e.id, e.text])).toEqual([["m-hello", "grok: "], ["m-hello", "hello"]]);
    expect(of("reply")).toEqual([{ type: "reply", id: "m-hello", text: "grok: hello", live: false }]);
    expect(of("tool")).toContainEqual({ type: "tool", id: "plan", tool: "To-do", summary: "1 of 1 done", status: "done", output: "✓ Answer" });
    expect(events.at(-1)).toEqual({ type: "turn.done", status: "completed", answer: "grok: hello" });
  });

  it("sends the next message only once the turn before it is over", async () => {
    const { driver, of, sent } = await open();
    driver.send("run the tests");
    driver.send("two");
    await settle();
    expect(sent("session/prompt")).toHaveLength(1);                       // the first waits for your answer
    driver.answer(of("permission")[0].id, true);
    await settle();
    expect(sent("session/prompt").map((m) => (m.params!.prompt as { text: string }[])[0].text)).toEqual(["run the tests", "two"]);
    expect(of("turn.done")).toEqual([{ type: "turn.done", status: "completed", answer: "grok: two" }]);
  });

  it("shows a tool call as it starts and as it ends, and asks before it runs", async () => {
    const { driver, events, of, grok } = await open();
    driver.send("run the tests");
    await settle();
    expect(of("reply")).toEqual([{ type: "reply", id: "m-0", text: "Let me check.", live: false }]);
    expect(of("tool")[0]).toEqual({ type: "tool", id: "t1", tool: "Command", summary: "npm test", status: "running" });
    const asked = of("permission")[0];
    expect(asked).toMatchObject({ tool: "Command", summary: "npm test", detail: "npm test", action: { kind: "command", command: "npm test" } });
    driver.answer(asked.id, true);
    await settle();
    const answer = grok.received.find((m) => !m.method && m.id === 100);
    expect(answer).toEqual({ jsonrpc: "2.0", id: 100, result: { outcome: { outcome: "selected", optionId: "yes" } } });
    expect(of("permission.answered")).toEqual([{ type: "permission.answered", id: asked.id, allowed: true }]);
    expect(of("tool").find((e) => e.id === "t1" && e.status === "done")).toEqual({ type: "tool", id: "t1", tool: "Command", summary: "npm test", status: "done", output: "passed" });
    expect(events.at(-1)).toEqual({ type: "turn.done", status: "completed", answer: "grok: run the tests" });
  });

  it("answers a denied request with its reject-once option, never an always one, and goes on", async () => {
    const { driver, events, of, grok } = await open();
    driver.send("run the tests");
    await settle();
    driver.answer(of("permission")[0].id, false);
    driver.answer(of("permission")[0].id, true);                         // once only
    await settle();
    const answers = grok.received.filter((m) => !m.method);
    expect(answers).toEqual([{ jsonrpc: "2.0", id: 100, result: { outcome: { outcome: "selected", optionId: "no" } } }]);
    expect(of("permission.answered")).toEqual([{ type: "permission.answered", id: of("permission")[0].id, allowed: false }]);
    expect(of("tool").at(-2)).toMatchObject({ id: "t1", status: "error", output: "You said no." });
    expect(events.at(-1)).toMatchObject({ type: "turn.done", status: "completed" });
  });

  it("declines at once what can't be allowed just once, and says so, instead of asking you", async () => {
    const { driver, of, grok } = await open();
    driver.send("run always the tests");
    await settle();
    expect(of("permission")).toEqual([]);
    expect(of("note")).toEqual([{ type: "note", tone: "error", text: "Grok offered no way to allow “npm test” only once, so it was declined." }]);
    expect(grok.received.filter((m) => !m.method)).toEqual([{ jsonrpc: "2.0", id: 100, result: { outcome: { outcome: "selected", optionId: "no" } } }]);
  });

  it("asks about a file change with its paths and what goes into it", async () => {
    const { driver, of } = await open();
    driver.send("edit the notes");
    await settle();
    const asked = of("permission")[0];
    expect(asked).toMatchObject({ tool: "Edit", summary: "notes.md", action: { kind: "files", paths: [`${ROOT}/notes.md`] } });
    expect(asked.detail).toBe("notes.md\n+ hello");
  });

  it("cancels a turn: it tells Grok, withdraws an open request, and the turn ends interrupted", async () => {
    const waiting = await open();
    waiting.driver.send("wait for it");
    await settle();
    await waiting.driver.interrupt();
    await settle();
    expect(waiting.sent("session/cancel")).toEqual([{ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "gs-1" } }]);
    expect(waiting.events.at(-1)).toEqual({ type: "turn.done", status: "interrupted", error: "The turn was interrupted." });

    const asking = await open();
    asking.driver.send("run the tests");
    await settle();
    await asking.driver.interrupt();
    await settle();
    const id = asking.of("permission")[0].id;
    expect(asking.of("permission.answered")).toEqual([{ type: "permission.answered", id, allowed: false }]);
    expect(asking.grok.received.filter((m) => !m.method)).toEqual([{ jsonrpc: "2.0", id: 100, result: { outcome: { outcome: "cancelled" } } }]);
    expect(asking.events.at(-1)).toMatchObject({ type: "turn.done", status: "interrupted" });
    asking.driver.send("hello");                                           // the session stays open
    await settle();
    expect(asking.events.at(-1)).toEqual({ type: "turn.done", status: "completed", answer: "grok: hello" });
  });

  it("ends its process when closed, withdrawing what it asked", async () => {
    const { driver, events, of, grok } = await open();
    driver.send("run the tests");
    await settle();
    driver.close();
    await settle();
    expect(grok.killed()).toBe(1);
    expect(of("permission.answered")).toHaveLength(1);
    expect(of("note")).toEqual([]);
    expect(events.at(-1)).toEqual({ type: "ended" });
  });

  it("says why when its process crashes mid-turn, and says nothing after it ended", async () => {
    const { driver, events, of } = await open();
    driver.send("crash now");
    await settle();
    expect(of("note")).toEqual([{ type: "note", text: "Grok stopped: panic: out of cheese", tone: "error" }]);
    expect(of("reply")).toEqual([{ type: "reply", id: "m-crash", text: "starting", live: false }]);
    expect(events.at(-1)).toEqual({ type: "ended" });
    expect(of("turn.done")).toEqual([]);
    expect(JSON.stringify(events)).not.toContain("Codex");
    driver.send("hello");                                                  // nothing to send it to
    await settle();
    expect(events.at(-1)).toEqual({ type: "ended" });
  });

  it("fails to start, closing its process, to pick up a session or with another protocol version", async () => {
    const host = { root: ROOT, emit: () => undefined };
    const old = fakeGrok();
    await expect(grokEngine(grokWire("grok", old.start))({ cwd: ROOT, resume: "gs-0" }, host)).rejects.toThrow("earlier session");
    expect(old.killed()).toBe(1);
    const newer = fakeGrok({ version: 2 });
    await expect(grokEngine(grokWire("grok", newer.start))({ cwd: ROOT }, host)).rejects.toThrow("version 2 of its protocol");
    expect([newer.killed(), newer.received.some((m) => m.method === "session/new")]).toEqual([1, false]);
  });

  it("picks up an earlier session, without showing its history again", async () => {
    const grok = fakeGrok({ loads: true });
    const events: AgentEvent[] = [];
    const driver = await grokEngine(grokWire("grok", grok.start))({ cwd: ROOT, resume: "gs-0" }, { root: ROOT, emit: (e) => events.push(e) });
    await settle();
    expect([events.map((e) => e.type), grok.received.some((m) => m.method === "session/new")]).toEqual([["session"], false]);
    expect(events[0]).toMatchObject({ type: "session", sessionId: "gs-0" });
    driver.send("and now?");
    await settle();
    expect(grok.received.find((m) => m.method === "session/prompt")?.params).toMatchObject({ sessionId: "gs-0" });
    expect(events.at(-1)).toEqual({ type: "turn.done", status: "completed", answer: "grok: and now?" });
  });

  it("refuses what it doesn't offer (files, terminals), and leaves Grok's thoughts out of the chat", async () => {
    const { driver, events, of, grok } = await open();
    driver.send("read a.txt");
    await settle();
    expect(grok.received.find((m) => !m.method && m.id === 100)).toMatchObject({ error: { message: "terminALL can't answer that." } });
    expect(events.at(-1)).toEqual({ type: "turn.done", status: "completed", answer: "grok: read a.txt" });
    driver.send("wait");
    await settle();
    expect(of("reply.delta").map((e) => e.text)).toEqual(["grok: ", "read a.txt"]);     // the thought isn't shown
    await driver.interrupt();
  });
});

describe("a tool line", () => {
  it("names the file it reads, and a tool of Grok's own as Grok calls it", () => {
    const events: AgentEvent[] = [];
    const reader = new GrokReader((e) => events.push(e), ROOT);
    const meta = (label: string) => ({ _meta: { "x.ai/tool": { label } } });
    reader.take({ sessionUpdate: "tool_call", toolCallId: "a", title: "Read `a.txt`", kind: "read", locations: [{ path: `${ROOT}/src/a.txt` }], ...meta("Read") });
    reader.take({ sessionUpdate: "tool_call", toolCallId: "b", title: "List `src`", ...meta("List Files") });
    expect(events.map((e) => (e.type === "tool" ? [e.tool, e.summary] : []))).toEqual([["Read", "src/a.txt"], ["List Files", "List `src`"]]);
  });
});

describe("what auto mode reads from Grok's permission requests", () => {
  const reader = () => new GrokReader(() => undefined, ROOT);
  const verdict = (toolCall: Record<string, unknown>) => {
    const a = approvalOf(reader().asked(toolCall).action, "/Users/me");
    return check(a.kind, a.title, a.detail, ROOT, { home: "/Users/me", realpath: (p) => p });
  };

  it("checks a command or a change it can see, like any agent's", () => {
    expect(verdict({ toolCallId: "a", kind: "execute", title: "Clean", rawInput: { command: ["rm", "-rf", "/etc"] } })).toBe("it deletes files");
    expect(verdict({ toolCallId: "b", kind: "execute", title: "Test", rawInput: { command: "npm test" } })).toBe("");
    expect(verdict({ toolCallId: "c", kind: "edit", title: "Edit", locations: [{ path: "/etc/hosts" }] })).toBe("it changes a file outside the project");
    expect(verdict({ toolCallId: "d", kind: "edit", title: "Edit", locations: [{ path: `${ROOT}/a.ts` }] })).toBe("");
    expect(verdict({ toolCallId: "d2", kind: "execute", title: "Shell", rawInput: { command: "bash", args: ["-c", "rm -rf ~/notes"] } }))
      .toBe("it deletes files");                                         // its arguments are checked with it
  });

  it("never lets through what it can't see: a command without its text, a change without its files, a tool named like a safe one", () => {
    expect(verdict({ toolCallId: "e", kind: "execute", title: "Run the tests" })).toContain("auto mode can't check");
    expect(verdict({ toolCallId: "f", kind: "edit", title: "Tidy up" })).toContain("auto mode can't check");
    expect(verdict({ toolCallId: "g", title: "Read" })).toContain("auto mode can't check");
    expect(verdict({ toolCallId: "h", kind: "read", title: "Grep", rawInput: { pattern: "x" } })).toContain("auto mode can't check");
    expect(verdict({ toolCallId: "i", kind: "execute", title: "Run", rawInput: { command: "bash", args: { script: "rm -rf /" } } }))
      .toContain("auto mode can't check");                             // arguments it can't read whole
    expect(verdict({ toolCallId: "j", kind: "execute", title: "Run", rawInput: { args: ["-rf", "/"] } })).toContain("auto mode can't check");
  });
});
