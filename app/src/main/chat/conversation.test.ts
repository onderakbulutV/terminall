import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { Conversation, permissionDetail, toolSummary } from "./conversation";

const kinds = (c: Conversation) => c.state().items.map((i) => i.kind);

describe("a chat's conversation", () => {
  it("takes Claude Code's session and model when it starts", () => {
    const c = new Conversation("c1", "/code/acme-api");
    c.take({ type: "system", subtype: "init", session_id: "s-1", model: "claude-opus-5-5", parent_tool_use_id: null });
    expect(c.state()).toMatchObject({ sessionId: "s-1", model: "claude-opus-5-5", status: "starting" });
  });

  it("grows Claude's text as it streams, then keeps the whole message's text", () => {
    const c = new Conversation("c1", "/x");
    c.you("hello");
    expect(c.state().status).toBe("working");
    c.take({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } });
    c.take({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "text" } } });
    c.take({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi " } } });
    c.take({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "there" } } });
    expect(c.state().items[1]).toMatchObject({ kind: "claude", text: "Hi there", live: true });
    c.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "Hi there." }] } });
    expect(c.state().items[1]).toMatchObject({ kind: "claude", text: "Hi there.", live: false });
    c.take({ type: "result", subtype: "success", is_error: false, result: "Hi there." });
    expect(c.state().status).toBe("idle");
    expect(kinds(c)).toEqual(["you", "claude"]);
  });

  it("matches what streamed with the whole text by order, when each block comes as a message of its own", () => {
    const c = new Conversation("c1", "/x");
    const ev = (event: object) => c.take({ type: "stream_event", parent_tool_use_id: null, event });
    ev({ type: "message_start" });
    ev({ type: "content_block_start", index: 0, content_block: { type: "thinking" } });
    ev({ type: "content_block_start", index: 1, content_block: { type: "text" } });
    ev({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Done" } });
    c.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "thinking", thinking: "" }] } });
    c.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "Done." }] } });
    c.take({ type: "result", subtype: "success", is_error: false });
    expect(c.state().items).toMatchObject([{ kind: "claude", text: "Done.", live: false }]);
  });

  it("lists a tool call and gives it its outcome, shortened", () => {
    const c = new Conversation("c1", "/x");
    c.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test\n--watch" } }] } });
    expect(c.state().items[0]).toMatchObject({ kind: "tool", tool: "Bash", summary: "npm test", status: "running" });
    c.take({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "x".repeat(5000) }] }] } });
    const tool = c.state().items[0];
    expect(tool).toMatchObject({ status: "error" });
    expect(tool.kind === "tool" && tool.output.length).toBeLessThan(4010);
  });

  it("waits for you on a permission request, and works again once every one is answered", () => {
    const c = new Conversation("c1", "/x");
    c.you("run it");
    c.ask("p1", "Bash", { command: "rm -rf build" });
    expect(c.state().status).toBe("waiting");
    expect(c.state().items[1]).toMatchObject({ kind: "permission", summary: "rm -rf build", detail: "rm -rf build", answer: "" });
    c.answered("p1", false);
    expect(c.state()).toMatchObject({ status: "working" });
    expect(c.state().items[1]).toMatchObject({ answer: "denied" });
  });

  it("leaves a subagent's messages inside its tool call, and notes an error result", () => {
    const c = new Conversation("c1", "/x");
    expect(c.take({ type: "assistant", parent_tool_use_id: "task-1", message: { content: [{ type: "text", text: "sub" }] } })).toBe(false);
    c.take({ type: "result", subtype: "error_during_execution", is_error: true, result: "" });
    expect(c.state().items).toMatchObject([{ kind: "note", tone: "error", text: "Claude stopped with an error." }]);
  });

  it("sums tool calls up in one line, and shows a permission's whole command or file", () => {
    expect(toolSummary("Grep", { pattern: "TODO", path: "src" })).toBe("“TODO” in src");
    expect(toolSummary("Edit", { file_path: "/a/b.ts" })).toBe("/a/b.ts");
    expect(toolSummary("WebFetch", { url: "https://example.com" })).toBe("https://example.com");
    expect(permissionDetail("Edit", { file_path: "a.ts", old_string: "x", new_string: "y" })).toBe("a.ts\n\n- x\n+ y");
    expect(toolSummary("Write", { file_path: "/code/api/src/app.ts" }, "/code/api")).toBe("src/app.ts");
    expect(toolSummary("Write", { file_path: "/elsewhere/x.ts" }, "/code/api")).toBe("/elsewhere/x.ts");
  });

  it("names a file in the chat's folder by its path in it, even when the folder's path goes through a link", () => {
    const c = new Conversation("c1", tmpdir());
    c.take({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: `${realpathSync(tmpdir())}/notes/a.txt` } }] } });
    expect(c.state().items[0]).toMatchObject({ summary: "notes/a.txt" });
  });
});
