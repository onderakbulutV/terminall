import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { ChatState } from "@shared/chat";
import { ChatService, type StartQuery } from "./chatService";

/** A stand-in for the SDK: it reads your messages and answers each, asking to run a command when told to. */
function fakeQuery(): { start: StartQuery; options: Record<string, unknown>[] } {
  const options: Record<string, unknown>[] = [];
  const start: StartQuery = ({ prompt, options: o }) => {
    options.push(o);
    const canUseTool = o.canUseTool as (t: string, i: Record<string, unknown>, x: { signal: AbortSignal }) => Promise<{ behavior: string }>;
    async function* run() {
      yield { type: "system", subtype: "init", session_id: "s-1", model: "claude-opus-5-5", parent_tool_use_id: null };
      for await (const m of prompt) {
        const text = String((m as { message: { content: string } }).message.content);
        if (text.startsWith("run")) {
          const p = await canUseTool("Bash", { command: "npm test" }, { signal: new AbortController().signal });
          yield { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: p.behavior }] } };
        } else {
          yield { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: `echo ${text}` }] } };
        }
        yield { type: "result", subtype: "success", is_error: false, result: "" };
      }
    }
    const it = run();
    return Object.assign(it, { interrupt: async () => undefined, close: () => void it.return(undefined) });
  };
  return { start, options };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

describe("chats", () => {
  it("starts Claude Code in the folder with every tool asked first, and answers each message", async () => {
    const fake = fakeQuery();
    const states: ChatState[] = [];
    const service = new ChatService(async () => fake.start, (s) => states.push(s), 0);
    const started = await service.start({ cwd: tmpdir() });
    expect("id" in started).toBe(true);
    if (!("id" in started)) return;
    expect(fake.options[0]).toMatchObject({ cwd: tmpdir(), permissionMode: "default", includePartialMessages: true });
    service.send(started.id, "hello");
    await settle();
    const last = states.at(-1)!;
    expect(last).toMatchObject({ sessionId: "s-1", status: "idle" });
    expect(last.items.map((i) => [i.kind, "text" in i ? i.text : ""])).toEqual([["you", "hello"], ["claude", "echo hello"]]);
  });

  it("waits for the window's answer before Claude runs a tool", async () => {
    const fake = fakeQuery();
    const states: ChatState[] = [];
    const service = new ChatService(async () => fake.start, (s) => states.push(s), 0);
    const started = await service.start({ cwd: tmpdir() });
    if (!("id" in started)) throw new Error("no chat");
    service.send(started.id, "run the tests");
    await settle();
    const asking = states.at(-1)!;
    expect(asking.status).toBe("waiting");
    const permission = asking.items.find((i) => i.kind === "permission")!;
    service.answer(started.id, permission.id, true);
    await settle();
    expect(states.at(-1)!.items.at(-1)).toMatchObject({ kind: "claude", text: "allow" });
  });

  it("won't start in a folder that doesn't exist, and ends a chat it closes", async () => {
    const fake = fakeQuery();
    const states: ChatState[] = [];
    const service = new ChatService(async () => fake.start, (s) => states.push(s), 0);
    expect(await service.start({ cwd: "/no/such/folder" })).toEqual({ error: "That folder can't be opened." });
    const started = await service.start({ cwd: tmpdir() });
    if (!("id" in started)) throw new Error("no chat");
    service.close(started.id);
    expect(states.at(-1)!.status).toBe("ended");
    expect(service.list()).toEqual([]);
  });

  it("continues an ended chat's Claude Code session, showing its conversation again", async () => {
    const fake = fakeQuery();
    const states: ChatState[] = [];
    const service = new ChatService(async () => fake.start, (s) => states.push(s), 0);
    const first = await service.start({ cwd: tmpdir() });
    if (!("id" in first)) throw new Error("no chat");
    service.send(first.id, "hello");
    await settle();
    service.close(first.id);
    const again = await service.start({ cwd: tmpdir(), resume: "s-1", from: first.id });
    if (!("id" in again)) throw new Error("no chat");
    expect(fake.options[1]).toMatchObject({ resume: "s-1" });
    expect(states.at(-1)!.items.map((i) => i.kind)).toEqual(["you", "claude", "note"]);
  });
});
