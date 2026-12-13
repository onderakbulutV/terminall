import { describe, expect, it } from "vitest";
import { Transcript } from "../claude/transcript";
import { GitRoots } from "../git/root";
import { HOME } from "../testing/fixtures";
import { makeSession, toolEvent } from "../timeline/testing";
import { timelineFor, type TimelineContext } from "./timeline";

const now = Date.now() / 1000;

function session(sid: string, name: string, failed: boolean) {
  const main = new Transcript(`${sid}.jsonl`, { home: HOME });
  main.events.push(toolEvent({ ts: now - 60, tool: "Bash", text: `${name} tests`, error: failed, done: now - 59 }));
  return makeSession({ sid, name, cwd: `${HOME}/${name}`, main, status: "idle" });
}

const ctx: TimelineContext = {
  sessions: [session("a", "api", true), session("w", "web", false)],
  flow: [{ ts: now - 30, sid: "a", name: "api", kind: "done", text: "finished · 2m" }],
  git: new GitRoots(HOME), historyHours: 24, now,
};

describe("the timeline query", () => {
  it("shows the selected row's timeline, with the feed's status changes", () => {
    const t = timelineFor({ sid: "a", all: false, query: "" }, ctx);
    expect(t.title).toBe("Timeline · api");
    expect(t.scope).toBe("row");
    expect(t.entries.map((e) => [e.kind, e.session])).toEqual([["status", "api"], ["error", "api"]]);
  });

  it("shows every session's with `all` or without a selection, searched", () => {
    expect(timelineFor({ sid: "a", all: true, query: "" }, ctx).title).toBe("Timeline · all sessions");
    const errors = timelineFor({ sid: null, all: false, query: "is:error" }, ctx);
    expect([errors.matched, errors.total]).toEqual([1, 3]);
    expect(errors.entries[0].session).toBe("api");
    expect(timelineFor({ sid: null, all: true, query: "web" }, ctx).entries.map((e) => e.session)).toEqual(["web"]);
  });

  it("searches only the first 200 characters of a query", () => {
    expect(timelineFor({ sid: null, all: true, query: "web" + " ".repeat(200) + "nothing" }, ctx).matched).toBe(1);
  });
});
