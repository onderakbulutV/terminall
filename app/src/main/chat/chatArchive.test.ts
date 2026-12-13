import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatState } from "@shared/chat";
import { FileChatArchive, restoredChat } from "./chatArchive";

const chat = (id: string, more: Partial<ChatState> = {}): ChatState =>
  ({ id, agent: "claude", cwd: "/tmp", status: "idle", sessionId: "s", model: "", items: [], ...more });

describe("kept chats", () => {
  it("come back ended, with nothing still streaming, running or waiting for an answer", () => {
    const restored = restoredChat(chat("a", { status: "working", items: [
      { kind: "reply", id: "r", text: "hal", live: true },
      { kind: "tool", id: "t", tool: "Bash", summary: "ls", status: "running", output: "" },
      { kind: "permission", id: "p", tool: "Write", summary: "a.txt", detail: "", answer: "" },
      { kind: "nonsense", id: "x" } as never,
    ] }));
    expect(restored).toMatchObject({ id: "a", status: "ended" });
    expect(restored!.items).toEqual([
      { kind: "reply", id: "r", text: "hal", live: false },
      { kind: "tool", id: "t", tool: "Bash", summary: "ls", status: "done", output: "" },
      { kind: "permission", id: "p", tool: "Write", summary: "a.txt", detail: "", answer: "denied" },
    ]);
    expect(restoredChat({ id: "b", agent: "someone", cwd: "/tmp", items: [] })).toBeNull();
  });

  it("are written newest first, at most the limit, and read back by the next run", () => {
    const path = join(mkdtempSync(join(tmpdir(), "chats-")), "chats.json");
    const archive = new FileChatArchive(path, 2, 0);
    archive.put(chat("a"));
    archive.put(chat("b"));
    archive.put(chat("a", { model: "m" }));
    archive.put(chat("c"));
    expect(new FileChatArchive(path).all().map((c) => c.id)).toEqual(["c", "a"]);
    archive.remove("c");
    expect(new FileChatArchive(path).all().map((c) => [c.id, c.status])).toEqual([["a", "ended"]]);
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(1);
  });

  it("start empty from a file that can't be read", () => {
    const path = join(mkdtempSync(join(tmpdir(), "chats-")), "chats.json");
    writeFileSync(path, "{ not json");
    expect(new FileChatArchive(path).all()).toEqual([]);
  });
});
