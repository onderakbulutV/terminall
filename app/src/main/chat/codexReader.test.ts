import { describe, expect, it } from "vitest";
import { Conversation } from "./conversation";
import { CodexReader, commandText } from "../../core/drivers/codex/codexReader";

const setup = () => { const c = new Conversation("c1", "codex", "/code/api"); return { c, r: new CodexReader((e) => c.apply(e), c.root) }; };

describe("reading what Codex's server tells", () => {
  it("grows Codex's message as it streams and settles it when it is complete, leaving your own message out", () => {
    const { c, r } = setup();
    c.you("hi");
    expect(r.take("item/started", { item: { id: "u1", type: "userMessage", content: [] } })).toBe(false);
    r.take("item/started", { item: { id: "m1", type: "agentMessage", text: "" } });
    r.take("item/agentMessage/delta", { itemId: "m1", delta: "Hel" });
    r.take("item/agentMessage/delta", { itemId: "m1", delta: "lo" });
    expect(c.state().items[1]).toMatchObject({ kind: "reply", text: "Hello", live: true });
    r.take("item/completed", { item: { id: "m1", type: "agentMessage", text: "Hello." } });
    expect(c.state().items).toMatchObject([{ kind: "you" }, { kind: "reply", text: "Hello.", live: false }]);
  });

  it("shows a command as typed, failing when it exits with an error, and file changes by their path in the folder", () => {
    const { c, r } = setup();
    r.take("item/started", { item: { id: "x1", type: "commandExecution", command: "/bin/zsh -lc 'npm test'", status: "inProgress" } });
    expect(c.state().items[0]).toMatchObject({ kind: "tool", tool: "Command", summary: "npm test", status: "running" });
    r.take("item/completed", { item: { id: "x1", type: "commandExecution", command: "/bin/zsh -lc 'npm test'", aggregatedOutput: "1 failed", exitCode: 1, status: "completed" } });
    expect(c.state().items[0]).toMatchObject({ status: "error", output: "1 failed" });
    r.take("item/started", { item: { id: "f1", type: "fileChange", status: "inProgress",
      changes: [{ path: "/code/api/src/a.ts", kind: { type: "update", move_path: null }, diff: "-a\n+b" }, { path: "/code/api/b.md", kind: { type: "add" }, diff: "hi" }] } });
    expect(c.state().items[1]).toMatchObject({ tool: "Edit", summary: "Changed src/a.ts, Added b.md", status: "running" });
    expect(r.fileChange("f1")).toEqual({ paths: ["/code/api/src/a.ts", "/code/api/b.md"], summary: "Changed src/a.ts, Added b.md", detail: "Changed src/a.ts\n-a\n+b\n\nAdded b.md\nhi" });
  });

  it("keeps Codex's plan as a to-do list, notes an error it won't retry, and leaves its reasoning out", () => {
    const { c, r } = setup();
    expect(r.take("item/completed", { item: { id: "z", type: "reasoning", summary: [], content: [] } })).toBe(false);
    r.take("turn/plan/updated", { turnId: "t1", plan: [{ step: "Read", status: "completed" }, { step: "Fix", status: "inProgress" }] });
    expect(c.state().items[0]).toMatchObject({ tool: "To-do", summary: "1 of 2 done", status: "running", output: "✓ Read\n› Fix" });
    expect(r.take("error", { error: { message: "Reconnecting" }, willRetry: true })).toBe(false);
    r.take("error", { error: { message: "Rate limited" }, willRetry: false });
    expect(c.state().items[1]).toMatchObject({ kind: "note", tone: "error", text: "Rate limited" });
  });

  it("takes the shell's wrapper off a command", () => {
    expect(commandText("/bin/zsh -lc ls")).toBe("ls");
    expect(commandText("/bin/zsh -lc \"ls -A\"")).toBe("ls -A");
    expect(commandText("bash -lc 'npm test'")).toBe("npm test");
    expect(commandText(String.raw`/bin/zsh -lc "printf '%s\\n' \"hi\" > a.txt"`)).toBe(String.raw`printf '%s\n' "hi" > a.txt`);
    expect(commandText("ls")).toBe("ls");
  });
});

describe("Codex's own sub-agents", () => {
  it("are told with their task, model and effort, and end when Codex says so", () => {
    const told: object[] = [];
    const r = new CodexReader((e) => told.push(e), "/code/api");
    expect(r.take("item/completed", { item: { id: "c1", type: "collabAgentToolCall", tool: "spawnAgent", prompt: "Check the tests\nin api",
      model: "gpt-7-sol", reasoningEffort: "high", receiverThreadIds: ["th-2"], status: "completed", agentsStates: {} } })).toBe(false);
    r.take("item/completed", { item: { id: "a1", type: "subAgentActivity", agentThreadId: "th-2", agentPath: "worker", kind: "started",
      model: "gpt-7-sol-mini" } });
    r.take("item/completed", { item: { id: "c2", type: "collabAgentToolCall", tool: "wait", receiverThreadIds: ["th-2"], status: "completed",
      agentsStates: { "th-2": { status: "errored", message: "boom" } } } });
    r.take("item/completed", { item: { id: "a2", type: "subAgentActivity", agentThreadId: "th-9", agentPath: "/root/read_files",
      kind: "started", model: "gpt-7-sol" } });                                // one whose spawn wasn't seen: named by its path
    expect(told.splice(3)).toEqual([{ type: "subagent", id: "th-9", task: "read files", model: "gpt-7-sol", status: "running" }]);
    expect(told).toEqual([
      { type: "subagent", id: "th-2", task: "Check the tests", model: "gpt-7-sol", effort: "high", status: "running" },
      { type: "subagent", id: "th-2", task: "Check the tests", model: "gpt-7-sol-mini", effort: "high", status: "running" },
      { type: "subagent", id: "th-2", task: "Check the tests", model: "gpt-7-sol-mini", effort: "high", status: "failed" },
    ]);
  });
});
