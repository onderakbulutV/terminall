import { appendFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { readTail } from "../files";
import { HOME, tempDir, writeLines } from "../testing/fixtures";
import { callText } from "./calls";
import { event, line, PAGINATED, usage } from "./fixtures";
import { CodexTranscript } from "./rollout";

let dir: string;

function parse(lines: string[], name = "rollout.jsonl"): CodexTranscript {
  const t = new CodexTranscript(writeLines(dir, name, lines), { home: HOME });
  t.update(readTail);
  return t;
}

beforeEach(() => {
  dir = tempDir();
});

describe("CodexTranscript", () => {
  it("reads a paginated rollout", () => {
    const t = parse(PAGINATED);
    expect([t.threadId, t.historyMode, t.cliVersion, t.model, t.cwd]).toEqual(["t-1", "paginated", "0.173.0", "gpt-test", "/tmp/proj"]);
    expect(t.events.map((e) => [e.tool, e.text])).toEqual([
      ["prompt", "Fix the login bug"], ["Bash", "pytest -q tests/test_login.py"], ["Read", "/tmp/proj/app/login.py"],
      ["Edit", "/tmp/proj/app/login.py"], ["Write", "/tmp/proj/tests/test_new.py"], ["WebSearch", "flask login session"]]);
    const bash = t.events[1];
    expect(bash.error).toBe(true);
    expect(bash.done - bash.ts).toBe(6);                    // started when the command did, not when it was logged
    expect(bash.output).toBe("exit code 1");
    expect(bash.detail).toBe("$ pytest -q tests/test_login.py\n# in /tmp/proj");
    expect(t.edits).toEqual([
      { ts: t.events[3].ts, path: "/tmp/proj/app/login.py", tool: "Edit" },
      { ts: t.events[4].ts, path: "/tmp/proj/tests/test_new.py", tool: "Write" }]);
    expect(t.turns.map((x) => [x.role, x.text])).toEqual([["user", "Fix the login bug"], ["assistant", "Looking at it.\n\nFixed."]]);
    expect(t.lastPrompt).toBe("Fix the login bug");
    expect([t.busy, t.pending.size, t.bad]).toEqual([false, 0, 0]);
    expect(t.dirs.get("/tmp/proj/app")).toBe(t.events[3].ts);   // the latest tool there
  });

  it("reads usage, context and limits", () => {
    const t = parse(PAGINATED);
    expect([...t.msgs.keys()].sort()).toEqual(["r1", "r2"]);          // usage records win over token_count
    const msgs = [...t.msgs.values()];
    expect(msgs.reduce((sum, m) => sum + m.output, 0)).toBe(150);
    expect(msgs.every((m) => m.cost === 0)).toBe(true);
    expect([t.context, t.window]).toEqual([29980, 400000]);
    expect(t.limits?.primary?.usedPercent).toBe(12);
    expect(t.limits?.secondary?.windowMinutes).toBe(10080);
    expect(t.limits?.plan).toBe("plus");
  });

  it("shows a running turn and a pending call until its output arrives", () => {
    // the turn has started and a command waits (for approval or to finish): nothing after the call yet
    const t = parse(PAGINATED.slice(0, 7));
    expect(t.busy).toBe(true);
    expect([...t.pending.values()].map((e) => e.text)).toEqual(["pytest -q tests/test_login.py"]);
    expect(t.events.map((e) => e.tool)).toEqual(["prompt"]);          // shown as running, not yet as an event
    appendFileSync(t.path, PAGINATED.slice(7).join("\n") + "\n");
    t.update(readTail);
    expect([t.busy, t.pending.size]).toEqual([false, 0]);
  });

  it("uses token_count without usage records", () => {
    const t = parse(PAGINATED.filter((x) => !x.includes('"token_usage_record"')));
    expect([...t.msgs.values()].map((m) => m.output)).toEqual([120]);
  });

  it("reads a legacy rollout", () => {
    const t = parse([
      line(0, "session_meta", { id: "t-2", cwd: "/tmp/old", cli_version: "0.40.0" }),
      line(1, "turn_context", { cwd: "/tmp/old", model: "gpt-old", approval_policy: "on-request" }),
      event(1, { type: "user_message", message: "List the files" }),
      line(2, "response_item", { type: "function_call", name: "shell", call_id: "c9",
        arguments: JSON.stringify({ command: ["bash", "-lc", "ls -la"] }) }),
      line(3, "response_item", { type: "function_call_output", call_id: "c9", output: "a\nb" }),
      event(4, { type: "patch_apply_end", success: true, changes: { "/tmp/old/x.py": { add: { content: "x" } } } }),
      event(5, { type: "agent_message", message: "Done." }),
      event(5, { type: "token_count", info: { last_token_usage: usage(10, 500) } }),
    ]);
    expect(t.historyMode).toBe("legacy");
    expect(t.events.map((e) => [e.tool, e.text, Boolean(e.done)])).toEqual([
      ["prompt", "List the files", false], ["Bash", "ls -la", true], ["Write", "/tmp/old/x.py", true]]);
    expect(t.turns.map((x) => x.role)).toEqual(["user", "assistant"]);
    expect([...t.msgs.values()].map((m) => m.output)).toEqual([10]);
  });

  it("counts broken lines without stopping", () => {
    const t = parse([...PAGINATED.slice(0, 3), "{not json", '{"type":"event_msg"}', ...PAGINATED.slice(3)]);
    expect([t.bad, t.threadId, t.events.length]).toEqual([2, "t-1", 6]);
  });

  it("marks an aborted turn as interrupted", () => {
    const t = parse([...PAGINATED.slice(0, 7), event(20, { type: "turn_aborted", reason: "interrupted" })]);
    expect([t.busy, t.pending.size, t.lastStop]).toEqual([false, 0, "end_turn"]);
    expect(t.lastInterrupt).toBe(t.busySince);
  });

  it("waits for a line to be complete, and starts again when the file was rewritten", () => {
    const t = parse(PAGINATED.slice(0, 5));
    const next = PAGINATED[5];
    appendFileSync(t.path, next.slice(0, 30));
    t.update(readTail);
    expect(t.turns).toHaveLength(1);
    appendFileSync(t.path, next.slice(30) + "\n");
    t.update(readTail);
    expect(t.turns).toHaveLength(2);
    writeFileSync(t.path, line(0, "session_meta", { id: "t-9", cwd: "/tmp/x" }) + "\n");
    t.update(readTail);
    expect([t.threadId, t.turns.length, t.busy, t.historyMode]).toEqual(["t-9", 0, false, "legacy"]);
  });
});

describe("callText", () => {
  it("reads the command a call runs", () => {
    expect(callText({ type: "local_shell_call", action: { command: ["git", "status"] } })).toBe("git status");
    expect(callText({ type: "function_call", arguments: '{"command":["ls","-la"]}' })).toBe("ls -la");
    expect(callText({ type: "function_call", arguments: '{"cmd":"make test"}' })).toBe("make test");
    expect(callText({ type: "custom_tool_call", input: "*** Begin Patch apply_patch" })).toBe("apply_patch");
    expect(callText({ type: "custom_tool_call", input: 'exec_command({cmd:"echo \\"hi\\""})' })).toBe('echo "hi"');
    expect(callText({ type: "function_call", name: "view_image", arguments: "not json" })).toBe("view_image");
    expect(callText({ type: "function_call", arguments: "{}" })).toBe("tool");
  });
});
