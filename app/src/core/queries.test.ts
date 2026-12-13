import { describe, expect, it } from "vitest";
import type { Dashboard } from "./dashboard";
import { answer } from "./queries";
import { makeSession } from "./timeline/testing";

const dashboard = { sessions: [] } as unknown as Dashboard;

describe("queries", () => {
  it("answers a known query, and says when a session isn't there", async () => {
    expect(await answer("replies", { sid: "nope" }, { dashboard, now: 0 })).toEqual({ ok: true, result: null });
  });

  it("refuses a kind it doesn't know", async () => {
    expect(await answer("nothing" as never, {} as never, { dashboard, now: 0 })).toEqual({ ok: false, error: "Unknown query nothing." });
  });
});

describe("the compare view's replies", () => {
  it("answers both rows, with where each reply field would type", async () => {
    const sessions = [makeSession({ sid: "s1", name: "api-refactor", tty: "ttys003" }),
      makeSession({ sid: "codex:5100", name: "csv-export", agent: "codex", tty: "ttys004" })];
    const ctx = { dashboard: { sessions } as unknown as Dashboard, now: 0, terminalOnTty: new Map([["ttys003", "t1"]]) };
    const reply = await answer("compareReplies", { left: "s1", right: "codex:5100" }, ctx);
    if (!reply.ok) throw new Error(reply.error);
    expect(reply.result.left?.title).toBe("Replies · api-refactor");
    expect(reply.result.left?.target).toEqual({ sid: "s1", name: "api-refactor", provider: "Claude", tty: "ttys003",
      live: true, terminal: "t1" });
    expect(reply.result.right?.agent).toBe("Codex");
    expect(reply.result.right?.target.terminal).toBeNull();
    const gone = await answer("compareReplies", { left: "gone", right: null }, ctx);
    expect(gone).toEqual({ ok: true, result: { left: null, right: null } });
  });
});

describe("what the window typed into a session", () => {
  it("becomes a feed line of that session, and nothing for a row that isn't listed", async () => {
    const noted: unknown[][] = [];
    const sessions = [makeSession({ sid: "s1", name: "api-refactor" })];
    const dashboard = { sessions, addFlow: (...args: unknown[]) => noted.push(args) } as unknown as Dashboard;
    expect(await answer("noteSent", { sid: "s1", kind: "dash", text: "fix the tests" }, { dashboard, now: 50 }))
      .toEqual({ ok: true, result: { noted: true } });
    await answer("noteSent", { sid: "s1", kind: "enter", text: "ignored" }, { dashboard, now: 51 });
    expect(await answer("noteSent", { sid: "gone", kind: "dash", text: "x" }, { dashboard, now: 52 }))
      .toEqual({ ok: true, result: { noted: false } });
    expect(await answer("noteSent", { sid: "s1", kind: "answer" as never, text: "x" }, { dashboard, now: 53 }))
      .toEqual({ ok: true, result: { noted: false } });
    expect(noted).toEqual([[50, "s1", "api-refactor", "dash", "fix the tests"], [51, "s1", "api-refactor", "enter", ""]]);
  });
});
