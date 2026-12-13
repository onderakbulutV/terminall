import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { ChatState } from "@shared/chat";
import type { ChatArchive } from "./chatArchive";
import { ChatService } from "./chatService";
import { claudeEngine, type StartQuery } from "./claude/claudeEngine";
import { codexEngine, SANDBOX_NOTE, type MakeCodex } from "./codex/codexEngine";

/** A stand-in for Claude Code's SDK: it answers each message, asking to run a command when told to. */
function fakeClaude(): { start: StartQuery; options: Record<string, unknown>[] } {
  const options: Record<string, unknown>[] = [];
  const start: StartQuery = ({ prompt, options: o }) => {
    options.push(o);
    const canUseTool = o.canUseTool as (t: string, i: Record<string, unknown>, x: { signal: AbortSignal }) => Promise<{ behavior: string }>;
    async function* run() {
      yield { type: "system", subtype: "init", session_id: "s-1", model: "claude-opus-5-5", parent_tool_use_id: null };
      for await (const m of prompt) {
        const text = String((m as { message: { content: string } }).message.content);
        const said = text.startsWith("run")
          ? (await canUseTool("Bash", { command: "npm test" }, { signal: new AbortController().signal })).behavior : `echo ${text}`;
        yield { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: said }] } };
        yield { type: "result", subtype: "success", is_error: false, result: "" };
      }
    }
    const it = run();
    return Object.assign(it, { interrupt: async () => undefined, close: () => void it.return(undefined) });
  };
  return { start, options };
}

/** A stand-in for Codex's SDK: each turn answers with what it was given. */
function fakeCodex(): { make: MakeCodex; threads: Record<string, unknown>[] } {
  const threads: Record<string, unknown>[] = [];
  const thread = (id: string) => ({
    id,
    runStreamed: async (input: string) => ({ events: (async function* () {
      yield { type: "item.completed", item: { id: `m-${input}`, type: "agent_message", text: `codex: ${input}` } };
      yield { type: "turn.completed", usage: {} };
    })() }),
  });
  const make: MakeCodex = () => ({
    startThread: (o) => { threads.push(o); return thread("th-1"); },
    resumeThread: (id, o) => { threads.push({ ...o, resumed: id }); return thread(id); },
  });
  return { make, threads };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

function setup() {
  const claude = fakeClaude();
  const codex = fakeCodex();
  const states: ChatState[] = [];
  const service = new ChatService({ claude: claudeEngine(async () => claude.start), codex: codexEngine(async () => codex.make) }, (s) => states.push(s), 0);
  const start = async (agent: "claude" | "codex", extra = {}) => {
    const r = await service.start({ agent, cwd: tmpdir(), ...extra });
    if (!("id" in r)) throw new Error(r.error);
    return r.id;
  };
  return { claude, codex, states, service, start };
}

describe("chats", () => {
  it("starts Claude Code in the folder with every tool asked first, and answers each message", async () => {
    const { claude, states, service, start } = setup();
    const id = await start("claude");
    expect(claude.options[0]).toMatchObject({ cwd: tmpdir(), permissionMode: "default", includePartialMessages: true });
    expect(states.at(-1)!.status).toBe("idle");
    service.send(id, "hello");
    await settle();
    expect(states.at(-1)).toMatchObject({ agent: "claude", sessionId: "s-1", status: "idle" });
    expect(states.at(-1)!.items.map((i) => [i.kind, "text" in i ? i.text : ""])).toEqual([["you", "hello"], ["reply", "echo hello"]]);
  });

  it("waits for the window's answer before Claude runs a tool", async () => {
    const { states, service, start } = setup();
    const id = await start("claude");
    service.send(id, "run the tests");
    await settle();
    expect(states.at(-1)!.status).toBe("waiting");
    const permission = states.at(-1)!.items.find((i) => i.kind === "permission")!;
    service.answer(id, permission.id, true);
    await settle();
    expect(states.at(-1)!.items.at(-1)).toMatchObject({ kind: "reply", text: "allow" });
  });

  it("starts Codex in its sandbox, says so, and runs one turn per message", async () => {
    const { codex, states, service, start } = setup();
    const id = await start("codex");
    expect(codex.threads[0]).toMatchObject({ workingDirectory: tmpdir(), sandboxMode: "workspace-write", approvalPolicy: "never", networkAccessEnabled: false });
    service.send(id, "one");
    service.send(id, "two");
    await settle();
    const last = states.at(-1)!;
    expect(last).toMatchObject({ agent: "codex", sessionId: "th-1", status: "idle" });
    expect(last.items.map((i) => ("text" in i ? i.text : i.kind))).toEqual([SANDBOX_NOTE, "one", "two", "codex: one", "codex: two"]);
  });

  it("won't start in a folder that doesn't exist, ends a chat it closes, and continues it in place with its conversation", async () => {
    const { claude, states, service, start } = setup();
    expect(await service.start({ agent: "claude", cwd: "/no/such/folder" })).toEqual({ error: "That folder can't be opened." });
    const first = await start("claude");
    service.send(first, "hello");
    await settle();
    expect(await service.start({ agent: "claude", cwd: tmpdir(), from: first })).toEqual({ error: "That chat can't be continued." });
    service.close(first);
    expect(states.at(-1)!.status).toBe("ended");
    expect(service.list().map((c) => [c.id, c.status])).toEqual([[first, "ended"]]);
    expect(await start("claude", { from: first })).toBe(first);
    expect(claude.options[1]).toMatchObject({ resume: "s-1" });
    expect(states.at(-1)!.items.map((i) => i.kind)).toEqual(["you", "reply"]);
    expect(service.list().map((c) => [c.id, c.status])).toEqual([[first, "idle"]]);
  });

  it("keeps the chats you wrote in, lists them again when it starts, and forgets the ones you drop", async () => {
    const kept = new Map<string, ChatState>();
    const archive: ChatArchive = { all: () => [...kept.values()], put: (c) => void kept.set(c.id, c), remove: (id) => void kept.delete(id), flush: () => undefined };
    const claude = fakeClaude();
    const engines = { claude: claudeEngine(async () => claude.start), codex: codexEngine(async () => fakeCodex().make) };
    const first = new ChatService(engines, () => undefined, 0, archive);
    const quiet = await first.start({ agent: "claude", cwd: tmpdir() });
    const busy = await first.start({ agent: "claude", cwd: tmpdir(), workspace: "w-1" });
    if (!("id" in busy) || !("id" in quiet)) throw new Error("no chat");
    first.send(busy.id, "hello");
    await settle();
    first.closeAll();
    expect([...kept.keys()]).toEqual([busy.id]);

    const again = new ChatService(engines, () => undefined, 0, archive);
    expect(again.list()).toMatchObject([{ id: busy.id, status: "ended", workspace: "w-1", sessionId: "s-1" }]);
    again.forget(busy.id);
    expect(again.list()).toEqual([]);
    expect(kept.size).toBe(0);
  });
});
