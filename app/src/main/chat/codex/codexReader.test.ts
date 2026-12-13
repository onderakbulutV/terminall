import { describe, expect, it } from "vitest";
import { Conversation } from "../conversation";
import { CodexReader, commandText } from "./codexReader";

const setup = () => { const c = new Conversation("c1", "codex", "/code/api"); return { c, r: new CodexReader(c) }; };

describe("reading Codex's events", () => {
  it("takes the thread, grows its message, and ends the turn", () => {
    const { c, r } = setup();
    c.you("hi");
    r.take({ type: "thread.started", thread_id: "th-1" });
    r.take({ type: "item.started", item: { id: "m1", type: "agent_message", text: "Hel" } });
    r.take({ type: "item.updated", item: { id: "m1", type: "agent_message", text: "Hello" } });
    expect(c.state().items[1]).toMatchObject({ kind: "reply", text: "Hello", live: true });
    r.take({ type: "item.completed", item: { id: "m1", type: "agent_message", text: "Hello." } });
    r.take({ type: "turn.completed", usage: {} });
    expect(c.state()).toMatchObject({ sessionId: "th-1", status: "idle", items: [{ kind: "you" }, { kind: "reply", text: "Hello.", live: false }] });
  });

  it("shows a command as typed, failing when it exits with an error, and file changes by their path in the folder", () => {
    const { c, r } = setup();
    r.take({ type: "item.started", item: { id: "x1", type: "command_execution", command: "bash -lc 'npm test'", aggregated_output: "", status: "in_progress" } });
    expect(c.state().items[0]).toMatchObject({ kind: "tool", tool: "Command", summary: "npm test", status: "running" });
    r.take({ type: "item.completed", item: { id: "x1", type: "command_execution", command: "bash -lc 'npm test'", aggregated_output: "1 failed", exit_code: 1, status: "completed" } });
    expect(c.state().items[0]).toMatchObject({ status: "error", output: "1 failed" });
    r.take({ type: "item.completed", item: { id: "f1", type: "file_change", status: "completed", changes: [{ path: "/code/api/src/a.ts", kind: "update" }, { path: "/code/api/b.md", kind: "add" }] } });
    expect(c.state().items[1]).toMatchObject({ tool: "Edit", summary: "Changed src/a.ts, Added b.md", status: "done" });
  });

  it("notes a failed turn and leaves Codex's reasoning out", () => {
    const { c, r } = setup();
    expect(r.take({ type: "item.completed", item: { id: "z", type: "reasoning", text: "thinking" } })).toBe(false);
    r.take({ type: "turn.failed", error: { message: "Rate limited" } });
    expect(c.state()).toMatchObject({ status: "idle", items: [{ kind: "note", tone: "error", text: "Rate limited" }] });
    expect(commandText("/bin/zsh -lc \"ls -A\"")).toBe("ls -A");
    expect(commandText("ls")).toBe("ls");
  });
});
