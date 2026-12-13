import { describe, expect, it } from "vitest";
import { Conversation } from "./conversation";

describe("a chat's conversation", () => {
  it("is working once you write, waits on a permission, and works again once every one is answered", () => {
    const c = new Conversation("c1", "claude", "/x");
    c.you("run it");
    expect(c.state().status).toBe("working");
    c.ask("p1", "Bash", "rm -rf build", "rm -rf build");
    expect(c.state().status).toBe("waiting");
    c.answered("p1", false);
    expect(c.state()).toMatchObject({ status: "working", agent: "claude" });
    expect(c.state().items[1]).toMatchObject({ kind: "permission", answer: "denied" });
  });

  it("grows a reply, settles what is still live when the turn ends, and keeps a tool's output once it ran", () => {
    const c = new Conversation("c1", "codex", "/x");
    c.reply("r1", "Hi", true);
    c.grow("r1", " there");
    c.tool("t1", "Command", "npm test", "running");
    c.tool("t1", "Command", "npm test", "done", "ok");
    c.idle();
    expect(c.state()).toMatchObject({ status: "idle", items: [{ kind: "reply", text: "Hi there", live: false }, { kind: "tool", status: "done", output: "ok" }] });
  });

  it("shows an ended chat's conversation again when it is continued, its open requests denied", () => {
    const first = new Conversation("c1", "claude", "/x");
    first.you("go");
    first.ask("p1", "Bash", "ls", "ls");
    const again = new Conversation("c2", "claude", "/x", "", first.state().items);
    expect(again.state().items.map((i) => (i.kind === "permission" ? i.answer : i.kind))).toEqual(["you", "denied"]);
  });
});
