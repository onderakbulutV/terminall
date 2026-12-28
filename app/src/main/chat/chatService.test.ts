import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatAgent } from "@shared/agents";
import { grokEngine } from "../../core/drivers/grok/grokEngine";
import { grokWire } from "../../core/drivers/grok/grokWire";
import { fakeGrok } from "../../core/drivers/grok/fakeGrok";
import type { ChatState } from "@shared/chat";
import type { ChatArchive } from "./chatArchive";
import { ChatService } from "./chatService";
import { claudeEngine } from "../../core/drivers/claude/claudeEngine";
import { codexEngine, SANDBOX_NOTE } from "../../core/drivers/codex/codexEngine";
import { fakeCodexServer } from "../../core/drivers/codex/fakeCodexServer";
import { fakeClaude } from "../../core/drivers/claude/fakeClaude";
import { needsCli } from "../../core/drivers/needsCli";


const grok = grokEngine(grokWire("grok", fakeGrok().start));
const settle = () => new Promise((r) => setTimeout(r, 10));

function setup() {
  const claude = fakeClaude();
  const codex = fakeCodexServer();
  const states: ChatState[] = [];
  const service = new ChatService({ claude: claudeEngine(async () => claude.start), codex: codexEngine(codex.open), grok }, (s) => states.push(s), 0);
  const start = async (agent: ChatAgent, extra = {}) => {
    const r = await service.start({ agent, cwd: tmpdir(), ...extra });
    if (!("id" in r)) throw new Error(r.error);
    return r.id;
  };
  return { claude, codex, states, service, start };
}

describe("chats", () => {
  it("runs Grok like the others: its reply, and its question answered by you", async () => {
    const { service, states, start } = setup();
    const id = await start("grok");
    service.send(id, "run the tests");
    await settle();
    const asked = states.at(-1)!.items.find((i) => i.kind === "permission");
    expect(states.at(-1)).toMatchObject({ agent: "grok", status: "waiting" });
    service.answer(id, asked!.id, true);
    await settle();
    expect(states.at(-1)!.status).toBe("idle");
    expect(JSON.stringify(states.at(-1)!.items)).toContain("grok: run the tests");
  });

  it("says an agent isn't installed instead of starting it, and starts it once it is", async () => {
    const { claude, codex } = setup();
    const folder = mkdtempSync(join(tmpdir(), "chat-clis-")), path = join(folder, "claude");
    const service = new ChatService({ claude: needsCli("claude", path, claudeEngine(async () => claude.start)), codex: codexEngine(codex.open), grok }, () => {}, 0);
    expect(await service.start({ agent: "claude", cwd: tmpdir() }))
      .toEqual({ error: "Claude Code isn't installed. Install it in Settings › Providers.", notInstalled: true });
    expect(claude.options).toEqual([]);
    writeFileSync(path, "", { mode: 0o755 });
    expect(await service.start({ agent: "claude", cwd: tmpdir() })).toHaveProperty("id");
    rmSync(folder, { recursive: true });
  });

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

  it("starts Codex in its sandbox asking for every step, says so, and runs one turn per message", async () => {
    const { codex, states, service, start } = setup();
    const id = await start("codex");
    expect(codex.folders).toEqual([tmpdir()]);
    expect(codex.requests.find((r) => r.method === "thread/start")?.params).toMatchObject({ cwd: tmpdir(), approvalPolicy: "untrusted", sandbox: "workspace-write" });
    service.send(id, "one");
    service.send(id, "two");
    await settle();
    const last = states.at(-1)!;
    expect(last).toMatchObject({ agent: "codex", sessionId: "th-1", model: "gpt-5.5", status: "idle" });
    expect(last.items.map((i) => ("text" in i ? i.text : i.kind))).toEqual([SANDBOX_NOTE, "one", "two", "codex: one", "codex: two"]);
  });

  it("asks you before Codex runs a command, and tells Codex what you answered", async () => {
    const { codex, states, service, start } = setup();
    const id = await start("codex");
    service.send(id, "run the tests");
    await settle();
    expect(states.at(-1)!.status).toBe("waiting");
    const card = states.at(-1)!.items.find((i) => i.kind === "permission")!;
    expect(card).toMatchObject({ tool: "Command", summary: "npm test", detail: "npm test\n\nWhy: It runs the tests." });
    service.answer(id, card.id, false);
    await settle();
    const last = states.at(-1)!;
    expect(last.status).toBe("idle");
    expect(last.items.find((i) => i.kind === "tool")).toMatchObject({ status: "error", output: "Not run: you declined it." });
    expect(last.items.find((i) => i.kind === "permission")).toMatchObject({ answer: "denied" });
    expect(codex.requests.at(-1)?.method).toBe("turn/start");
  });

  it("shows a file Codex wants to change, with what goes into it, and lets the change through when you allow it", async () => {
    const { states, service, start } = setup();
    const id = await start("codex");
    service.send(id, "edit the notes");
    await settle();
    const card = states.at(-1)!.items.find((i) => i.kind === "permission")!;
    expect(card).toMatchObject({ tool: "Edit", summary: "Added notes.md", detail: "Added notes.md\nhello" });
    service.answer(id, card.id, true);
    await settle();
    expect(states.at(-1)!.items.find((i) => i.kind === "tool")).toMatchObject({ tool: "Edit", summary: "Added notes.md", status: "done" });
    expect(states.at(-1)!.items.at(-1)).toMatchObject({ kind: "reply", text: "codex: edit the notes" });
  });

  it("continues a Codex thread, and ends the chat when its server stops", async () => {
    const { codex, states, start } = setup();
    await start("codex", { resume: "th-9" });
    expect(codex.requests.find((r) => r.method === "thread/resume")?.params).toMatchObject({ threadId: "th-9", approvalPolicy: "untrusted" });
    codex.crash("out of memory");
    expect(states.at(-1)).toMatchObject({ status: "ended" });
    expect(states.at(-1)!.items.at(-1)).toMatchObject({ kind: "note", tone: "error", text: "Codex stopped: out of memory" });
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
    const engines = { claude: claudeEngine(async () => claude.start), codex: codexEngine(fakeCodexServer().open), grok };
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

  it("keeps a chat when something happens in it, not for each piece of an answer streaming in", async () => {
    const puts: string[] = [];
    const archive: ChatArchive = { all: () => [], put: (c) => void puts.push(c.status), remove: () => undefined, flush: () => undefined };
    const claude = fakeClaude();
    const service = new ChatService({ claude: claudeEngine(async () => claude.start), codex: codexEngine(fakeCodexServer().open), grok },
      () => undefined, 5, archive);
    const r = await service.start({ agent: "claude", cwd: tmpdir() });
    if (!("id" in r)) throw new Error(r.error);
    service.send(r.id, "hello");
    await new Promise((done) => setTimeout(done, 40));
    expect(puts.length).toBeGreaterThan(0);
    expect(puts.at(-1)).toBe("idle");                        // the finished turn is kept
    service.closeAll();
    expect(puts.at(-1)).toBe("ended");
  });
});
