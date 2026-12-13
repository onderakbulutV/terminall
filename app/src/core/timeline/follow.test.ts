import { describe, expect, it } from "vitest";
import { Transcript } from "../claude/transcript";
import { HOME } from "../testing/fixtures";
import { followed } from "./follow";
import { makeSession, toolEvent } from "./testing";

const now = 1_800_000_000;

function session(status: string) {
  const main = new Transcript("s.jsonl", { home: HOME });
  main.turns.push({ ts: now - 50, role: "user", text: "Fix the tests" }, { ts: now - 10, role: "assistant", text: "Fixed **two** tests." });
  main.events.push(
    toolEvent({ ts: now - 50, tool: "prompt", kind: "prompt", text: "Fix the tests" }),
    toolEvent({ ts: now - 40, tool: "Bash", text: "npm test", error: true, done: now - 39, output: "2 failed" }),
    toolEvent({ ts: now - 30, tool: "Edit", text: "src/a.ts", detail: "- a\n+ b", done: now - 29 }),
    toolEvent({ ts: now - 20, tool: "Read", text: "src/b.ts", agent: true, done: now - 19 }),
  );
  main.pending.set("call-9", toolEvent({ ts: now - 5, tool: "Bash", text: "npm test" }));
  return makeSession({ sid: "s1", name: "api", main, status });
}

describe("a session followed as a chat", () => {
  it("puts its messages and its own tools in order, failures with their output, and leaves its subagents out", () => {
    const f = followed(session("busy"), now);
    expect(f.items.map((i) => [i.kind, i.kind === "tool" ? `${i.tool} ${i.summary} ${i.status}` : i.kind === "thought" ? `${i.seconds}s` : i.text])).toEqual([
      ["you", "Fix the tests"], ["tool", "Bash npm test error"], ["tool", "Edit src/a.ts done"], ["reply", "Fixed **two** tests."],
      ["tool", "Bash npm test running"],
    ]);
    expect(f.items[1]).toMatchObject({ output: "2 failed" });
    expect(f.items[2]).toMatchObject({ output: "- a\n+ b" });
  });

  it("shows a tool left without a result as done once the session isn't working, and only the newest steps", () => {
    const f = followed(session("waiting"), now, 2);
    expect(f.now).toBe("waiting");
    expect(f.items).toHaveLength(2);
    expect(f.items.at(-1)).toMatchObject({ kind: "tool", status: "done" });
  });

  it("says it is thinking as soon as your message is in, before the session's status catches up, and how long it thought", () => {
    const main = new Transcript("s.jsonl", { home: HOME });
    main.turns.push({ ts: now - 3, role: "user", text: "Is this a session?" });
    main.thoughts.push({ ts: now - 1, seconds: 2 }, { ts: now - 1, seconds: 0 });
    const f = followed(makeSession({ sid: "s1", name: "api", main, status: "idle" }), now);
    expect(f).toMatchObject({ now: "working", doing: "thinking…" });
    expect(f.items).toEqual([{ kind: "you", id: expect.any(String), text: "Is this a session?" }, { kind: "thought", id: expect.any(String), seconds: 2 }]);
    main.lastInterrupt = now;                   // stopped with Esc: nothing is coming
    expect(followed(makeSession({ sid: "s1", name: "api", main, status: "idle" }), now).now).toBe("idle");
  });

  it("says what it is doing while busy, and that it waits for your answer in its terminal", () => {
    const busy = followed(session("busy"), now);
    expect(busy.now).toBe("working");
    expect(busy.doing).toContain("Bash");
    expect(followed(session("waiting"), now)).toMatchObject({ now: "waiting", doing: "waiting for your answer · Bash: npm test" });
  });
});
