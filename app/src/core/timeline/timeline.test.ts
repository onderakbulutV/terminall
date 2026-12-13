import { beforeEach, describe, expect, it } from "vitest";
import { RAW_WAITING, type Session } from "../claude/session";
import { Transcript } from "../claude/transcript";
import { assistant, HOME, tempDir, user } from "../testing/fixtures";
import { literal } from "./entry";
import { dayMonthHm, hm, hms, longDate, sameDay, stamp } from "./localTime";
import { promptAndReply, replies } from "./replies";
import { command, makeSession, makeSource, readTranscript, toolEvent } from "./testing";
import { buildTimeline, LIMIT } from "./timeline";
import type { FlowEvent, Shell, TimelineSource } from "./source";

let dir: string;
const now = Date.now() / 1000;

beforeEach(() => {
  dir = tempDir();
});

/** A Claude session whose test run failed with a 429, then replied. */
function claudeSession(): Session {
  const main = readTranscript(dir, "api.jsonl", [
    user(now - 600, "add rate limiting to the API"),
    assistant(now - 590, "m1", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "pytest -q", description: "Run tests" } }]),
    user(now - 580, [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "FAILED test_limits\nassert 429 == 200" }]),
    assistant(now - 570, "m2", [{ type: "text", text: "The API now sends 429 responses over the limit." }], "end_turn"),
  ]);
  return makeSession({ sid: "c-1", name: "api-refactor", cwd: "/tmp/acme-api", main, status: "idle" });
}

/** A Codex session with a failed call and one still running (Codex lists it only when it returns). */
function codexSession(): Session {
  const main = new Transcript("codex.jsonl", { home: HOME });
  main.model = "gpt-5-codex";
  main.events.push(
    toolEvent({ ts: now - 500, tool: "prompt", kind: "prompt", text: "Export the orders as CSV" }),
    toolEvent({ ts: now - 490, tool: "Bash", text: "python export.py", detail: "$ python export.py", error: true, done: now - 489,
      output: "KeyError: 'total'\nexit code 1" }),
  );
  main.turns.push({ ts: now - 500, role: "user", text: "Export the orders as CSV" },
    { ts: now - 480, role: "assistant", text: "Fixed the missing total column." });
  main.pending.set("call-2", toolEvent({ ts: now - 470, tool: "Bash", text: "pytest -q" }));
  return makeSession({ sid: "codex:4100", name: "csv-export-for-orders", cwd: "/tmp/acme-api", main, agent: "codex" });
}

function source(fields: Partial<TimelineSource> = {}): TimelineSource {
  return makeSource({ now, sessions: [claudeSession(), codexSession()], ...fields });
}

describe("timeline of sessions", () => {
  it("lists the recorded failures of both providers", () => {
    const data = buildTimeline(source(), null, "is:error");
    const errors = new Map(data.entries.map((e) => [`${e.provider}/${e.session}`, e]));
    expect([...errors.keys()].sort()).toEqual(["Claude/api-refactor", "Codex/csv-export-for-orders"]);
    const claude = errors.get("Claude/api-refactor")!;
    expect(claude).toMatchObject({ status: "failed", project: "acme-api", tool: "Bash" });
    expect(claude.detail.startsWith("$ pytest -q")).toBe(true);
    expect(claude.output).toContain("assert 429 == 200");
    const codex = errors.get("Codex/csv-export-for-orders")!;
    expect(codex.output).toContain("KeyError: 'total'");
    expect(codex.output.endsWith("exit code 1")).toBe(true);
  });

  it("shows a row's timeline and its metadata, newest first", () => {
    const data = buildTimeline(source(), "codex:4100");
    expect(data.title).toBe("Timeline · csv-export-for-orders");
    expect(data.scope).toBe("row");
    expect(data.meta).toMatchObject({ provider: "Codex", project: "acme-api", model: "gpt-5-codex", status: "working",
      folder: "/tmp/acme-api" });
    expect(new Set(data.entries.map((e) => e.kind))).toEqual(new Set(["prompt", "reply", "tool", "error"]));
    expect(data.entries.every((e) => e.session === "csv-export-for-orders")).toBe(true);
    expect(data.entries.filter((e) => e.status === "running").map((e) => e.title)).toEqual(["Bash: pytest -q"]);
    const times = data.entries.map((e) => e.ts);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("searches words and kinds", () => {
    const found = buildTimeline(source(), null, "429");
    const prompts = buildTimeline(source(), null, "is:prompt rate");
    const nothing = buildTimeline(source(), null, "no-such-thing-anywhere");
    expect(found.entries.map((e) => e.kind).sort()).toEqual(["error", "reply"]);
    expect(prompts.entries.map((e) => e.title)).toEqual(["add rate limiting to the API"]);
    expect(nothing.entries).toEqual([]);
    expect(nothing.matched).toBe(0);
    expect(nothing.total).toBeGreaterThan(0);
    const failed = buildTimeline(source(), null, "is:failed").entries;
    expect(failed.length).toBe(2);
    expect(failed).toEqual(buildTimeline(source(), null, "is:error").entries);
  });

  it("writes an entry from before today with its date", () => {
    const main = new Transcript("old.jsonl", { home: HOME });
    main.events.push(toolEvent({ ts: now - 30 * 3600, tool: "Read", text: "a.py" }));
    const src = makeSource({ now, recentHours: 48, sessions: [makeSession({ sid: "s", name: "s", main })] });
    expect(buildTimeline(src, null).entries[0].time).toMatch(/^\d{2}\.\d{2} \d{2}:\d{2}$/);
  });

  it("writes times in local time, as strftime does", () => {
    const ts = new Date(2026, 11, 13, 14, 5, 9).getTime() / 1000;
    expect([hm(ts), hms(ts), dayMonthHm(ts), stamp(ts), longDate(ts)])
      .toEqual(["14:05", "14:05:09", "13.12 14:05", "2026-12-13 14:05:09", "Sun 13 Dec 2026"]);
  });

  it("gives entries stable ids and writes their times in local time", () => {
    const [a] = buildTimeline(source(), "c-1", "is:prompt").entries;
    const [b] = buildTimeline(source(), "c-1", "is:prompt").entries;
    expect(a.id).toBe(b.id);
    expect(a.id).toMatch(/^c-1\|prompt\|\d+\.\d{3}\|[0-9a-f]+$/);
    expect(a.time).toBe(sameDay(a.ts, now) ? hms(a.ts) : dayMonthHm(a.ts));
    expect(a.stamp).toBe(stamp(a.ts));
  });

  it("leaves out entries outside the history window", () => {
    const data = buildTimeline(source({ recentHours: 0.05 }), "c-1");           // 3 minutes
    expect(data.entries).toEqual([]);
    expect(data.notes).toEqual(["No recorded activity from api-refactor in the last 0.05 h."]);
  });

  it("says why an open Codex row has no history", () => {
    const codex = makeSession({ sid: "codex:4100", name: "proj", agent: "codex" });
    const src = makeSource({ now, sessions: [codex] });
    const row = buildTimeline(src, "codex:4100");
    expect(row.entries).toEqual([]);
    expect(row.missing[0].reason).toContain("couldn't tell which Codex thread");
    expect(row.meta?.model).toBe("");
    expect(buildTimeline(src, null).missing[0].session).toBe("proj");
  });

  it("caps the entries and counts all of them", () => {
    const main = new Transcript("long.jsonl", { home: HOME });
    for (let i = 0; i < 400; i++) main.events.push(toolEvent({ ts: now - 1000 + i, tool: "Read", text: `file${i}.py` }));
    const data = buildTimeline(makeSource({ now, sessions: [makeSession({ sid: "s", name: "s", main })] }), null);
    expect(data.total).toBe(400);
    expect(data.entries.length).toBe(LIMIT);
    expect(data.entries[0].title).toBe("Read: file399.py");
  });
});

describe("Claude transcripts for the timeline", () => {
  it("keep a failed tool's output and a tool's full input", () => {
    const longCmd = "python -c 'print(1)' && ".repeat(20);
    const t = readTranscript(dir, "t.jsonl", [
      assistant(now - 60, "m1", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: longCmd, description: "Long one" } }]),
      user(now - 50, [{ type: "tool_result", tool_use_id: "t1", is_error: true,
        content: [{ type: "text", text: "boom\n".repeat(1000) + "Traceback: the end" }] }]),
    ]);
    const e = t.events[0];
    expect(e.error).toBe(true);
    expect(e.detail.startsWith("$ " + longCmd.slice(0, 40))).toBe(true);
    expect(e.detail.endsWith("# Long one")).toBe(true);
    expect(e.output.endsWith("Traceback: the end")).toBe(true);
    expect(e.output.startsWith("…")).toBe(true);
    expect([...e.output].length).toBe(2000);
  });
});

describe("terminals and the feed", () => {
  const flow = (ts: number, sid: string, name: string, kind: string, text = "", shell = 0): FlowEvent =>
    ({ ts, sid, name, kind, text, shell });
  const terminals = [{ tty: "ttys004", label: "dev server", cwd: "/tmp/acme-api", idle: false }];

  it("shows terminal activity and what terminALL sent", () => {
    const src = makeSource({ now, terminals, flow: [
      flow(now - 40, "term:ttys004", "⌨ dev server", "tstart", "started: npm test"),
      flow(now - 30, "term:ttys004", "⌨ dev server", "tdone", "finished: npm test · 12s"),
      flow(now - 20, "term:ttys004", "⌨ dev server", "tcmd", "npm run lint"),
      flow(now - 10, "c-1", "api-refactor", "answer", "3. No"),
    ] });
    const data = buildTimeline(src, "term:ttys004");
    expect(data.entries.slice(0, 2).map((e) => [e.kind, e.title])).toEqual([
      ["sent", "terminALL ran: “npm run lint”"], ["terminal", "finished: npm test · 12s"]]);
    expect(data.entries.every((e) => e.provider === "Terminal" && e.project === "acme-api")).toBe(true);
    expect(data.meta).toMatchObject({ provider: "Terminal", session: "dev server", status: "running" });
    expect(data.title).toBe("Timeline · ⌨ dev server");
    expect(data.notes.some((n) => n.startsWith("Terminals have no transcript"))).toBe(true);
    expect(data.notes.some((n) => n.includes("Only polling data"))).toBe(true);
    expect(buildTimeline(src, null, "is:sent").entries.map((e) => e.title))
      .toEqual(["terminALL answered: “3. No”", "terminALL ran: “npm run lint”"]);
  });

  it("leaves out polling events of a run zsh recorded", () => {
    const shell: Shell = { id: "1-100-1", pid: 100, tty: "ttys004", started: now - 800 };
    const src = makeSource({ now, terminals, shellLive: new Map([[shell.id, "ttys004"]]),
      shellProjects: new Map([["/tmp/acme-api", "acme-api"]]),
      shellCommands: [command(shell, 1, now - 100, "/tmp/acme-api", "npm test", { finished: now - 88, status: 1 })],
      flow: [flow(now - 98, "term:ttys004", "⌨ dev server", "tstart", "started: npm test", 100),
        flow(now - 86, "term:ttys004", "⌨ dev server", "tdone", "finished: npm test · 12s", 100),
        flow(now - 50, "term:ttys004", "⌨ dev server", "tstart", "started: ls", 0)] });   // shell unknown: stays
    const data = buildTimeline(src, "term:ttys004", "is:terminal");
    expect(data.entries.map((e) => [e.title, e.status])).toEqual([["started: ls", ""], ["npm test", "Exit 1 · 12s"]]);
    expect(data.notes[0]).toContain("commands zsh recorded");
  });
});

describe("commands recorded by zsh", () => {
  const shell: Shell = { id: "1-100-1", pid: 100, tty: "ttys004", started: now - 600 };
  const terminals = [{ tty: "ttys004", label: "api", cwd: "/tmp", idle: true }];
  const shellSource = (commands: ReturnType<typeof command>[], live = new Map([[shell.id, "ttys004"]]), terms = terminals) =>
    makeSource({ now, shellCommands: commands, shellLive: live, terminals: terms,
      shellProjects: new Map([[`${HOME}/docs-site`, "docs-site"]]) });

  it("shows them in their row and in all sessions, with folder, project and status", () => {
    const cwd = `${HOME}/docs-site`;
    const src = shellSource([
      command(shell, 1, now - 300, cwd, "npm ci", { finished: now - 259, status: 0 }),
      command(shell, 2, now - 200, cwd, "npm run build", { finished: now - 182, status: 1 }),
      command(shell, 3, now - 100, cwd, "npm run build -- --no-minify", { finished: now - 78, status: 0 }),
      command(shell, 4, now - 50, cwd, "git diff --stat", { finished: now - 49, status: 0 }),
    ]);
    const row = buildTimeline(src, "term:ttys004", "is:terminal");
    expect(row.entries.map((e) => [e.title, e.status])).toEqual([
      ["git diff --stat", "Exit 0 · 1s"], ["npm run build -- --no-minify", "Exit 0 · 22s"],
      ["npm run build", "Exit 1 · 18s"], ["npm ci", "Exit 0 · 41s"]]);
    expect(row.entries.every((e) => e.folder === "~/docs-site" && e.project === "docs-site" && e.session === "⌨ api"
      && e.key === "term:ttys004")).toBe(true);
    const everything = buildTimeline(src, null, "is:terminal");
    expect(row.entries.map((e) => e.id).every((id) => everything.entries.some((e) => e.id === id))).toBe(true);

    const failed = buildTimeline(src, null, "is:failed-command");
    expect(failed.entries.map((e) => [e.title, e.failed, e.kind])).toEqual([["npm run build", true, "terminal"]]);
    expect(buildTimeline(src, null, "is:failed").entries).toEqual([]);          // "failed" means failed tools
    expect(buildTimeline(src, null, "no-minify").entries.map((e) => e.title)).toEqual(["npm run build -- --no-minify"]);
    expect(buildTimeline(src, null, "is:terminal ~/docs-site").entries.length).toBe(4);
  });

  it("keeps a running command's id when it finishes", () => {
    const c = command(shell, 1, now - 30, "/tmp", "npm test");
    const running = buildTimeline(shellSource([c]), "term:ttys004").entries;
    c.finished = now - 2;
    c.status = 3;
    const done = buildTimeline(shellSource([c]), "term:ttys004").entries;
    expect(running.map((e) => [e.status, e.failed])).toEqual([["running · 30s", false]]);
    expect(done.map((e) => [e.status, e.failed])).toEqual([["Exit 3 · 28s", true]]);
    expect(running[0].id).toBe("zsh|1-100-1|1");
    expect(done[0].id).toBe("zsh|1-100-1|1");
  });

  it("marks unknown statuses, and shows records of closed shells in all sessions only", () => {
    const cmds = [command(shell, 1, now - 90, "/tmp", "ssh box"),
      command(shell, 2, now - 60, "/tmp", "ls", { finished: now - 59, status: 0 }),
      command(shell, 3, now - 30, "/tmp", "", { flags: "u" })];
    expect(buildTimeline(shellSource(cmds), null).entries.map((e) => [e.title, e.status])).toEqual([
      ["(zsh didn't pass the command text)", "running · 30s"], ["ls", "Exit 0 · 1s"],
      ["ssh box", "Exit status unknown"]]);                  // a later command started: its end was missed
    const closed = shellSource(cmds, new Map(), []);
    const gone = buildTimeline(closed, null).entries;
    expect(gone.map((e) => e.status)).toEqual(["Exit status unknown", "Exit 0 · 1s", "Exit status unknown"]);
    expect(new Set(gone.map((e) => e.session))).toEqual(new Set(["⌨ zsh · ttys004"]));
    expect(buildTimeline(closed, "term:ttys004").entries).toEqual([]);
  });

  it("notes a command cut short when it was recorded", () => {
    const [e] = buildTimeline(shellSource([command(shell, 1, now - 5, "/tmp", "echo hi", { flags: "t" })]), null).entries;
    expect(e.detail).toBe("echo hi\n… (cut to its first 16,384 characters when it was recorded)");
  });

  it("shows command text literally, with control characters neutralised", () => {
    const src = shellSource([command(shell, 1, now - 5, "/tmp/\x1b[31mred", "echo '\x1b]0;pwned\x07' \u202eevil\nline 2\ttab",
      { finished: now, status: 0 })]);
    const [e] = buildTimeline(src, null).entries;
    expect(e.title + e.detail + e.folder).not.toContain("\x1b");
    expect(e.detail).not.toContain("\u202e");
    expect(e.detail).toBe("echo '\\x1b]0;pwned\\x07' \\u202eevil\nline 2\ttab");
    expect(e.title).toBe("echo '\\x1b]0;pwned\\x07' \\u202eevil line 2 tab");
    expect(e.folder).toBe("/tmp/\\x1b[31mred");
    expect(literal("plain 'quotes' \"and\" ü")).toBe("plain 'quotes' \"and\" ü");
  });
});

describe("search speed", () => {
  it("stays fast with twenty long sessions", () => {
    const sessions = Array.from({ length: 20 }, (_, n) => {
      const main = new Transcript(`s${n}.jsonl`, { home: HOME });
      main.events.push(toolEvent({ ts: now - 3000, tool: "prompt", kind: "prompt", text: `Session ${n}: refactor module ${n}` }));
      for (let i = 0; i < 1500; i++) {
        const failed = i % 250 === 0;
        main.events.push(toolEvent({ ts: now - 3000 + i, tool: "Bash", text: `pytest -q tests/test_${i % 97}.py`,
          detail: `$ pytest -q tests/test_${i % 97}.py`, done: now - 3000 + i + 0.5, error: failed,
          output: failed ? "FAILED: assertion error" : "" }));
      }
      return makeSession({ sid: `s-${n}`, name: `s-${n}`, cwd: `/tmp/p${n}`, main, live: false });
    });
    const src = makeSource({ now, sessions });
    const start = performance.now();
    const everything = buildTimeline(src, null);
    const errors = buildTimeline(src, null, "is:error assertion");
    const words = buildTimeline(src, null, "pytest test_42");
    const took = (performance.now() - start) / 3;
    expect(everything.total).toBeGreaterThanOrEqual(20 * 1000);
    expect(everything.entries.length).toBe(LIMIT);
    expect(errors.matched).toBe(20 * 6);
    expect(words.matched).toBeGreaterThan(0);
    expect(took).toBeLessThan(500);                  // ms
  });
});

describe("replies", () => {
  it("lists a session's last messages, oldest first, in local time", () => {
    const s = claudeSession();
    const data = replies(s, now);
    expect(data.title).toBe("Replies · api-refactor");
    expect(data.agent).toBe("Claude");
    expect(data.sub).toBe("last 2 messages · live");
    expect(data.working).toBe(false);
    expect(data.turns.map((t) => t.role)).toEqual(["you", "claude"]);
    const d = new Date((now - 600) * 1000);
    expect(data.turns[0].time).toBe(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(replies(s, now, null, 1).turns.map((t) => t.role)).toEqual(["claude"]);
  });

  it("is empty for a session without a transcript", () => {
    const data = replies(makeSession({ sid: "codex:1", name: "x", agent: "codex", status: RAW_WAITING }), now);
    expect(data.turns).toEqual([]);
    expect(data.agent).toBe("Codex");
  });

  it("gives the last prompt and the last reply on one line", () => {
    const s = claudeSession();
    s.main!.lastPrompt = "add rate\nlimiting";
    expect(promptAndReply(s, now)).toEqual({ lastPrompt: "add rate limiting",
      lastReply: { ts: now - 570, ago: "9m", text: "The API now sends 429 responses over the limit." } });
    expect(promptAndReply(makeSession({ sid: "x", name: "x" }), now)).toEqual({ lastPrompt: "", lastReply: null });
  });
});
