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
    expect(f.items.map((i) => [i.kind, "text" in i ? i.text : `${i.tool} ${i.summary} ${i.status}`])).toEqual([
      ["you", "Fix the tests"], ["tool", "Bash npm test error"], ["tool", "Edit src/a.ts done"], ["reply", "Fixed **two** tests."],
      ["tool", "Bash npm test running"],
    ]);
    expect(f.items[1]).toMatchObject({ output: "2 failed" });
    expect(f.items[2]).toMatchObject({ output: "- a\n+ b" });
  });

  it("shows a tool left without a result as done once the session isn't working, and only the newest steps", () => {
    const f = followed(session("idle"), now, 2);
    expect(f.working).toBe(false);
    expect(f.items).toHaveLength(2);
    expect(f.items.at(-1)).toMatchObject({ kind: "tool", status: "done" });
  });
});
