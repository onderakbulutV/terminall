import { appendFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { readTail } from "../files";
import { DEFAULT_SETTINGS } from "../settings";
import { assistant, HOME, iso, line, tempDir, user, writeLines } from "../testing/fixtures";
import { unwrapPastes } from "./records";
import { contextWindow, RAW_BUSY, RAW_IDLE, RAW_SHELL, RAW_WAITING, Session } from "./session";
import { Transcript } from "./transcript";

let dir: string;
const now = Date.now() / 1000;

function read(name: string, lines: string[], isAgent = false): Transcript {
  const t = new Transcript(writeLines(dir, name, lines), { home: HOME });
  t.update(readTail, isAgent);
  return t;
}

function session(main: Transcript, agents: Transcript[] = [], status = RAW_BUSY): Session {
  return new Session({ sid: "s1", name: "demo", cwd: "/tmp/proj", live: true, status, pid: 1, tty: "ttys001",
    started: 0, statusSince: 0, main, agents }, DEFAULT_SETTINGS);
}

beforeEach(() => {
  dir = tempDir();
});

describe("Transcript", () => {
  it("notes how long the agent thought before each step, counted from its prompt or its last tool's result", () => {
    const t = read("thought.jsonl", [
      user(now - 50, "is this a session?"),
      assistant(now - 46, "m1", [{ type: "thinking", thinking: "" }]),
      assistant(now - 45, "m1", [{ type: "tool_use", id: "a", name: "Bash", input: { command: "ls" } }]),
      user(now - 40, [{ type: "tool_result", tool_use_id: "a", is_error: false }]),
      assistant(now - 33, "m2", [{ type: "thinking", thinking: "" }]),
      assistant(now - 32, "m2", [{ type: "text", text: "Yes." }], "end_turn"),
    ]);
    expect(t.thoughts).toEqual([{ ts: now - 46, seconds: 4 }, { ts: now - 33, seconds: 7 }]);
  });

  it("parses tools, results, prompts and edits", () => {
    const t = read("t.jsonl", [
      user(now - 50, "please fix the bug"),
      assistant(now - 40, "m1", [{ type: "tool_use", id: "a", name: "Edit", input: { file_path: "/tmp/proj/app.py" } }]),
      user(now - 39, [{ type: "tool_result", tool_use_id: "a", is_error: false }]),
      assistant(now - 30, "m2", [{ type: "tool_use", id: "b", name: "Bash", input: { command: "pytest", description: "Run tests" } }]),
      user(now - 29, [{ type: "tool_result", tool_use_id: "b", is_error: true }]),
      assistant(now - 20, "m3", [{ type: "text", text: "Fixed." }], "end_turn"),
    ]);
    const tools = t.events.filter((e) => e.kind === "tool");
    expect(tools.map((e) => e.tool)).toEqual(["Edit", "Bash"]);
    expect(tools[0].done).toBeGreaterThan(0);
    expect(tools[0].error).toBe(false);
    expect(tools[1].error).toBe(true);
    expect(tools[1].text).toBe("Run tests");
    expect(t.events.filter((e) => e.kind === "prompt").map((e) => e.text)).toEqual(["please fix the bug"]);
    expect(t.edits[0]).toMatchObject({ path: "/tmp/proj/app.py", tool: "Edit" });
    expect(t.turns[t.turns.length - 1]).toMatchObject({ role: "assistant", text: "Fixed." });
    expect(t.msgs.size).toBe(3);
    expect(t.lastStop).toBe("end_turn");
  });

  it("reads only appended lines", () => {
    const t = read("t.jsonl", [user(now - 5, "first")]);
    appendFileSync(t.path, user(now - 1, "second") + "\n");
    t.update(readTail);
    expect(t.events.map((e) => e.text)).toEqual(["first", "second"]);
  });

  it("waits for a line to be complete, and counts bytes, not characters", () => {
    const t = read("t.jsonl", [user(now - 5, "très bien 🙂")]);
    appendFileSync(t.path, user(now - 1, "second").slice(0, 20));            // half a line, no newline yet
    t.update(readTail);
    expect(t.events).toHaveLength(1);
    appendFileSync(t.path, user(now - 1, "second").slice(20) + "\n");
    t.update(readTail);
    expect(t.events.map((e) => e.text)).toEqual(["très bien 🙂", "second"]);
  });

  it("starts again when the file was rewritten", () => {
    const t = read("t.jsonl", [user(now - 5, "a long first prompt that makes the file bigger"), user(now - 4, "two")]);
    writeFileSync(t.path, user(now - 1, "new") + "\n");
    t.update(readTail);
    expect(t.events.map((e) => e.text)).toEqual(["new"]);
  });

  it("uses the last main iteration for the context, and survives a compaction", () => {
    const usage = { input_tokens: 4, cache_read_input_tokens: 105535, cache_creation_input_tokens: 3505, output_tokens: 501,
      iterations: [
        { type: "message", input_tokens: 2, cache_read_input_tokens: 51744, cache_creation_input_tokens: 2047 },
        { type: "advisor_message", model: "claude-fable-5-2", input_tokens: 55485 },
        { type: "message", input_tokens: 2, cache_read_input_tokens: 53791, cache_creation_input_tokens: 1458 },
      ] };
    const t = read("t.jsonl", [assistant(now - 9, "m1", [{ type: "text", text: "hi" }], "tool_use", "claude-opus-5-5", usage)]);
    expect(t.context).toBe(2 + 53791 + 1458);
    appendFileSync(t.path, line({ type: "system", subtype: "compact_boundary", timestamp: iso(now - 5),
      compactMetadata: { trigger: "auto", preTokens: 821342 } }) + "\n");
    t.update(readTail);
    expect([t.context, t.contextPeak]).toEqual([0, 821342]);
    const s = session(t);
    expect(s.context()).toEqual({ used: 0, window: 0 });
    expect(s.contextPercent()).toBeNull();
  });

  it("unwraps a pasted prompt", () => {
    const sent = "Reply with only OK. " + "filler ".repeat(300);
    const recorded = '\n\n<pasted_content id="393b">\n' + sent.slice(0, 1022) + '\n</pasted_content id="393b">\n\n' + sent.slice(1022);
    expect(unwrapPastes(recorded)).toBe(sent);
    const t = read("t.jsonl", [user(now, recorded)]);
    expect(t.turns[t.turns.length - 1].text).toBe(sent.trim());
    expect(t.events[t.events.length - 1].kind).toBe("prompt");
  });

  it("counts lines that look like messages but can't be read", () => {
    const t = read("t.jsonl", [
      user(now - 3, "ok"),
      line({ type: "assistant", timestamp: iso(now - 2), message: { id: "x", content: "text" } }),
      '{"type":"user", broken',
    ]);
    expect([t.records, t.bad]).toEqual([1, 2]);
  });
});

describe("Session", () => {
  it("shows a pending tool and the waiting states", () => {
    const main = read("t.jsonl", [assistant(now - 3, "m1", [{ type: "tool_use", id: "x", name: "Bash", input: { description: "Build" } }])]);
    expect(session(main).activity(now)).toEqual({ status: "working", doing: "Bash: Build" });
    expect(session(main, [], RAW_WAITING).activity(now).status).toBe("input?");
  });

  it("reports waiting on a running subagent", () => {
    const main = read("main.jsonl", [assistant(now - 9, "m0", [{ type: "text", text: "ok" }])]);
    const agent = read("agent.jsonl", [
      assistant(now - 2, "a1", [{ type: "tool_use", id: "q", name: "Read", input: { file_path: "/x/y.py" } }]),
    ], true);
    agent.desc = "Translate the UI";
    expect(agent.agentRunning(now)).toBe(true);
    expect(session(main, [agent]).activity(now)).toEqual({ status: "working", doing: "⤷ waiting for subagent: Translate the UI · Read: /x/y.py" });
    expect(session(main, [agent], RAW_IDLE).activity(now).status).toBe("idle");

    const finished = read("done.jsonl", [assistant(now - 1, "a2", [{ type: "text", text: "done" }], "end_turn")], true);
    expect(finished.agentRunning(now)).toBe(false);
    expect(session(main, [finished]).activity(now)).toEqual({ status: "working", doing: "writing reply…" });
  });

  it("estimates the context window", () => {
    expect(contextWindow("claude-opus-5-5", 150_000, false, DEFAULT_SETTINGS)).toBe(200_000);
    expect(contextWindow("claude-opus-5-5", 150_000, true, DEFAULT_SETTINGS)).toBe(1_000_000);
    expect(contextWindow("claude-opus-5-5", 821_342, false, DEFAULT_SETTINGS)).toBe(1_000_000);
    expect(contextWindow("claude-opus-5-5", 821_342, false, { ...DEFAULT_SETTINGS, contextWindow: 400_000 })).toBe(400_000);
  });

  it("calls a quiet working session stuck, but not a long tool", () => {
    const quiet = read("q.jsonl", [assistant(now - 900, "m1", [{ type: "text", text: "…" }])]);
    const s = session(quiet);
    expect(s.isStuck(now)).toBe(true);
    expect(s.activity(now).doing.startsWith("⚠ no output for 15m")).toBe(true);
    expect(session(quiet, [], RAW_IDLE).isStuck(now)).toBe(false);

    const longTool = read("b.jsonl", [assistant(now - 900, "m2", [
      { type: "tool_use", id: "x", name: "Bash", input: { description: "Run the test suite" } }])]);
    const busy = session(longTool);
    expect(busy.isStuck(now)).toBe(false);
    expect(busy.activity(now).doing).toBe("⏳ Bash running for 15m: Run the test suite");
  });

  it("reads a background shell as idle", () => {
    const main = read("t.jsonl", [assistant(now - 5, "m1", [{ type: "text", text: "done" }], "end_turn")]);
    const s = session(main, [], RAW_SHELL);
    expect(s.activity(now)).toEqual({ status: "idle", doing: "⤷ a background command is running" });
    expect(s.isBusy).toBe(false);
  });

  it("adds up cost and tokens over a time range", () => {
    const main = read("t.jsonl", [
      assistant(now - 100, "m1", [{ type: "text", text: "a" }]),
      assistant(now - 10, "m2", [{ type: "text", text: "b" }]),
    ]);
    const all = session(main).totals();
    const recent = session(main).totals(now - 50);
    expect(all.output).toBe(200);
    expect(recent.output).toBe(100);
    expect(recent.cost).toBeCloseTo(all.cost / 2);
  });
});
