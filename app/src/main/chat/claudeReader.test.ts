import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { Conversation } from "./conversation";
import { permissionDetail, toolSummary } from "../../core/drivers/toolText";
import { ClaudeReader } from "../../core/drivers/claude/claudeReader";

const setup = (cwd = "/x") => { const c = new Conversation("c1", "claude", cwd); return { c, r: new ClaudeReader((e) => c.apply(e), c.root) }; };
const ev = (r: ClaudeReader, event: object) => r.take({ type: "stream_event", parent_tool_use_id: null, event });

describe("reading Claude Code's messages", () => {
  it("takes the session and model when it starts", () => {
    const { c, r } = setup();
    r.take({ type: "system", subtype: "init", session_id: "s-1", model: "claude-opus-5-5", parent_tool_use_id: null });
    expect(c.state()).toMatchObject({ sessionId: "s-1", model: "claude-opus-5-5" });
  });

  it("grows the text as it streams, then keeps the whole text, matched by order when each block comes on its own", () => {
    const { c, r } = setup();
    c.you("hello");
    ev(r, { type: "message_start" });
    ev(r, { type: "content_block_start", index: 0, content_block: { type: "thinking" } });
    ev(r, { type: "content_block_start", index: 1, content_block: { type: "text" } });
    ev(r, { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hi " } });
    ev(r, { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "there" } });
    expect(c.state().items[1]).toMatchObject({ kind: "reply", text: "Hi there", live: true });
    r.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "thinking", thinking: "" }] } });
    r.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "Hi there." }] } });
    r.take({ type: "result", subtype: "success", is_error: false });
    expect(c.state()).toMatchObject({ status: "idle", items: [{ kind: "you" }, { kind: "reply", text: "Hi there.", live: false }] });
  });

  it("lists a tool call and gives it its outcome, shortened", () => {
    const { c, r } = setup();
    r.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test\n--watch" } }] } });
    expect(c.state().items[0]).toMatchObject({ kind: "tool", tool: "Bash", summary: "npm test", status: "running" });
    r.take({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "x".repeat(5000) }] }] } });
    const tool = c.state().items[0];
    expect(tool).toMatchObject({ status: "error" });
    expect(tool.kind === "tool" && tool.output.length).toBeLessThan(4010);
  });

  it("leaves a subagent's messages inside its tool call, and notes an error result", () => {
    const { c, r } = setup();
    expect(r.take({ type: "assistant", parent_tool_use_id: "task-1", message: { content: [{ type: "text", text: "sub" }] } })).toBe(false);
    r.take({ type: "result", subtype: "error_during_execution", is_error: true, result: "" });
    expect(c.state().items).toMatchObject([{ kind: "note", tone: "error", text: "Claude stopped with an error." }]);
  });

  it("names a file in the folder by its path in it, even when the folder's path goes through a link", () => {
    const { c, r } = setup(tmpdir());
    r.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: `${realpathSync(tmpdir())}/notes/a.txt` } }] } });
    expect(c.state().items[0]).toMatchObject({ summary: "notes/a.txt" });
  });

  it("sums tool calls up in one line, and shows a permission's whole command or file", () => {
    expect(toolSummary("Grep", { pattern: "TODO", path: "src" })).toBe("“TODO” in src");
    expect(toolSummary("WebFetch", { url: "https://example.com" })).toBe("https://example.com");
    expect(toolSummary("Write", { file_path: "/code/api/src/app.ts" }, "/code/api")).toBe("src/app.ts");
    expect(toolSummary("Write", { file_path: "/elsewhere/x.ts" }, "/code/api")).toBe("/elsewhere/x.ts");
    expect(permissionDetail("Edit", { file_path: "a.ts", old_string: "x", new_string: "y" })).toBe("a.ts\n\n- x\n+ y");
  });
});

describe("Claude Code's own sub-agents", () => {
  it("are told apart, with their task, model and steps, and leave the chat as it was", () => {
    const { c } = setup();
    const told: object[] = [];
    const reader = new ClaudeReader((e) => { told.push(e); c.apply(e); }, c.root);
    reader.take({ type: "assistant", parent_tool_use_id: null, message: { content: [
      { type: "tool_use", id: "t1", name: "Task", input: { description: "Explore the parser", subagent_type: "Explore", prompt: "Look",
        model: "sonnet" } }] } });
    const shown = c.state().items.length;
    expect(reader.take({ type: "assistant", parent_tool_use_id: "t1", message: { model: "claude-haiku-5-5", content: [
      { type: "tool_use", id: "u1", name: "Grep", input: { pattern: "parse" } }] } })).toBe(false);
    reader.take({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Found it" }] } });
    expect(told.filter((e) => String((e as { type: string }).type).startsWith("subagent"))).toEqual([
      { type: "subagent", id: "t1", task: "Explore the parser", model: "sonnet", status: "running" },
      { type: "subagent", id: "t1", task: "Explore the parser", model: "claude-haiku-5-5", status: "running" },   // what it runs on
      { type: "subagent.step", id: "t1", text: `Grep: ${toolSummary("Grep", { pattern: "parse" }, c.root)}` },
      { type: "subagent", id: "t1", task: "Explore the parser", model: "claude-haiku-5-5", status: "done" },
    ]);
    expect(c.state().items.length).toBe(shown);                                 // nothing of the sub-agent's in the chat
  });
});
