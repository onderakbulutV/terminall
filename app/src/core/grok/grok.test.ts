// Grok's sessions, from records made up in the shape Grok keeps them in.
import type { ProgramStatus } from "../programStatus";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import type { TtyProcess } from "../system/processes";
import { tempDir } from "../testing/fixtures";
import { grokHome, GrokFiles } from "./store";
import { GrokSessions, nameOf } from "./sessions";
import { GrokTranscript, promptTime } from "./transcript";

const ID = "0f3c1d2e-aaaa-4bbb-8ccc-1234567890ab";
const SENT = Date.parse("2026-12-28T11:30:00Z") / 1000;      // 2:30 PM (UTC+3)
const NOW = SENT + 60;
const CWD = "/work/shop-api";

type Message = { role: string; content: unknown };
const prompt = (text: string): Message => ({ role: "user", content: [{ type: "text",
  text: `<timestamp>Monday, Dec 28, 2026, 2:30 PM (UTC+3)</timestamp>\n<user_query>\n${text}\n</user_query>` }] });
const says = (text: string, ...calls: [string, string, object][]): Message => ({ role: "assistant", content: [{ type: "reasoning", text: "" }, ...(text ? [{ type: "text", text }] : []),
  ...calls.map(([toolCallId, toolName, args]) => ({ type: "tool-call", toolCallId, toolName, args }))] });
const result = (toolCallId: string, said: string): Message => ({ role: "tool", content: [{ type: "tool-result", toolCallId, toolName: "x", result: said }] });

/** A Grok folder with one session, whose messages and turns a test adds. */
function grok(id = ID) {
  const root = tempDir(), dir = join(root, "agent-host", "sessions", id);
  mkdirSync(dir, { recursive: true });
  const meta = (more: object = {}) => writeFileSync(join(dir, "meta.json"), JSON.stringify({ sessionId: id, createdAtMs: SENT * 1000, updatedAtMs: NOW * 1000,
    title: "Retry failed payments", isArchived: false, workspacePaths: [CWD], ...more }));
  meta();
  writeFileSync(join(dir, "grok-session-model"), "grok-4.7\n");
  const db = new DatabaseSync(join(dir, "session.sqlite"));
  db.exec("create table Items (key text unique on conflict replace, value blob); create table Kept (key text unique on conflict replace, value blob)");
  let n = 0;
  const add = (...messages: Message[]) => {
    for (const m of messages) {
      n += 1;
      db.prepare("insert into Kept values (?, ?)").run(`agentKv:blob:${String(n).padStart(4, "0")}`, Buffer.from(JSON.stringify(m)));
      db.prepare("insert into Kept values (?, ?)").run(`agentKv:blob:b${n}`, Buffer.from([10, 1, 2, n]));      // Grok's own state between them
    }
  };
  const turns = (...ended: number[]) => writeFileSync(join(dir, "usage.json"), JSON.stringify({ turns: ended.map((at, i) => ({ turnNumber: i + 1, turnId: `t${i}`,
    endedAt: new Date(at * 1000).toISOString(), outputTokens: 100, totalTokens: 5000, primaryModelId: "grok-4.7" })) }));
  const open = (...windows: [number, string][]) => writeFileSync(join(root, "active_sessions.json"), JSON.stringify(windows.map(([pid, session_id]) => ({ pid, session_id, cwd: CWD }))));
  const wal = () => { db.exec("pragma journal_mode = wal"); db.close(); };      // closing it takes its side files away
  return { root, dir, wal, add, turns, open, meta, store: new GrokFiles(root) };
}

const window = (pid: number, args = "grok"): TtyProcess => ({ pid, ppid: 1, pgid: pid, tpgid: pid, sec: 30, args, name: "grok" });
function sessions(g: ReturnType<typeof grok>, windows: [string, TtyProcess[]][], told: ProgramStatus | null = null) {
  return new GrokSessions({ store: g.store, processes: () => new Map(windows), workingDirs: (pids) => new Map(pids.map((p) => [p, CWD])), program: () => told,
    home: "/home/me", settings: DEFAULT_SETTINGS });
}

describe("a Grok session's messages", () => {
  it("become prompts, replies, tool calls and changed files, with times between the prompt and the turn's end", () => {
    const g = grok();
    g.add({ role: "system", content: "You are…" }, { role: "user", content: "<user_info>\nmacOS\n</user_info>" }, prompt("Retry once on 429"),
      says("I'll look first.", ["c1", "Read", { path: `${CWD}/pay.ts` }]), result("c1", "1→code"),
      says("", ["c2", "StrReplace", { path: `${CWD}/pay.ts` }], ["c3", "Shell", { command: "npm test", working_directory: CWD }]),
      result("c2", "updated"), result("c3", "exit: 1\n1 failed"), says("One test still fails."));
    g.turns(SENT + 40);
    const tr = new GrokTranscript(ID, { home: "/home/me" });
    tr.refresh(g.store, NOW);
    expect(tr.events.map((e) => [e.tool, e.text, e.error])).toEqual([["prompt", "Retry once on 429", false], ["Read", `${CWD}/pay.ts`, false],
      ["StrReplace", `${CWD}/pay.ts`, false], ["Shell", "npm test", true]]);
    expect(tr.events.at(-1)!.output).toContain("1 failed");
    expect(tr.turns.map((t) => [t.role, t.text])).toEqual([["user", "Retry once on 429"], ["assistant", "I'll look first.\n\nOne test still fails."]]);
    expect(tr.edits.map((e) => e.path)).toEqual([`${CWD}/pay.ts`]);
    expect([tr.model, tr.busy, tr.pending.size, [...tr.msgs.values()].map((m) => m.output)]).toEqual(["grok-4.7", false, 0, [100]]);
    const at = tr.events.map((e) => e.ts);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect([at[0], at.at(-1)! < SENT + 40]).toEqual([SENT, true]);
  });

  it("are read as they are added, once each, and say what runs now", () => {
    const g = grok();
    g.add(prompt("Add retries"), says("", ["c1", "Shell", { command: "npm test" }]));
    const tr = new GrokTranscript(ID, { home: "" });
    tr.refresh(g.store, NOW);
    expect([tr.busy, [...tr.pending.values()].map((e) => e.text)]).toEqual([true, ["npm test"]]);
    g.add(result("c1", "exit: 0\nok"), says("Done."));
    tr.refresh(g.store, NOW + 5);
    tr.refresh(g.store, NOW + 6);
    expect([tr.busy, tr.pending.size, tr.events.length, tr.events[1].done, tr.lastTs]).toEqual([false, 0, 2, NOW + 5, NOW + 5]);
    g.add(prompt("And the docs"), says("", ["c2", "Write", { path: "/work/a.md" }]));
    g.turns(NOW + 6, NOW + 9);                                               // you stopped that turn: it ended with its call open
    tr.refresh(g.store, NOW + 10);
    expect([tr.busy, tr.pending.size]).toEqual([false, 0]);
  });

  it("are read without adding a file to Grok's folder", () => {
    const g = grok();
    g.add(prompt("Hi"), says("Hello"));
    const kept = readdirSync(g.dir).sort();
    expect([g.store.messages(ID, 0).length, readdirSync(g.dir).sort()]).toEqual([2, kept]);
    g.wal();                                                       // a database whose side files are gone
    const alone = readdirSync(g.dir).sort();
    expect([alone.some((f) => /-(wal|shm)$/.test(f)), g.store.messages(ID, 0).length, readdirSync(g.dir).sort()]).toEqual([false, 2, alone]);
  });

  it("count a turn you stopped once, though Grok writes it twice", () => {
    const g = grok();
    const turn = (turnId: string, totalTokens: number) => ({ turnNumber: 1, turnId, endedAt: new Date((SENT + 40) * 1000).toISOString(), outputTokens: 1, totalTokens });
    writeFileSync(join(g.dir, "usage.json"), JSON.stringify({ turns: [turn("t1", 0), turn("usage:t1", 900)] }));
    expect(g.store.turns(ID).map((t) => [t.id, t.total])).toEqual([["t1", 900]]);
  });

  it("have the time their prompt says", () => {
    const at = (s: string) => promptTime(`<timestamp>${s}</timestamp>`);
    expect(at("Monday, Dec 28, 2026, 2:30 PM (UTC+3)")).toBe(SENT);
    expect(at("Monday, Dec 28, 2026, 5:00 PM (UTC+5:30)")).toBe(SENT);
    expect([at("Monday, Dec 28, 2026, 11:30 AM (UTC)"), at("someday")]).toEqual([SENT, 0]);
  });
});

describe("Grok's rows", () => {
  it("are each window's open session, with what it does, then the recent ones no window has open", () => {
    const g = grok();
    g.add(prompt("Add retries"), says("", ["c1", "Shell", { command: "npm test" }]));
    g.open([501, ID]);
    const table: [string, TtyProcess[]][] = [["ttys001", [window(501), window(502, "grok host-server")]], ["ttys002", [window(700)]], ["ttys003", [window(800, "/x/grok agent stdio")]]];
    const { sessions: rows, owners } = sessions(g, table).scan(NOW);
    expect(rows.map((s) => [s.sid, s.name, s.agent, s.live, s.tty, s.resumeId, s.activity(NOW).status])).toEqual([
      [`grok:${ID}`, "retry-failed-payments", "grok", true, "ttys001", ID, "working"], ["grok:700", "shop-api", "grok", true, "ttys002", "", "idle"]]);
    expect(rows[0].activity(NOW).doing).toBe("Shell: npm test");
    expect([owners.get(`grok:${ID}`), owners.get("grok:700")]).toEqual([{ owner: `grok:${ID}`, durable: true }, { owner: "grok-run:700", durable: false }]);
    const closed = sessions(g, []).scan(NOW).sessions;
    expect(closed.map((s) => [s.sid, s.live, s.cwd, s.activity(NOW).status])).toEqual([[`grok:${ID}`, false, CWD, "closed"]]);
  });

  it("say what Grok tells its terminal: that it waits for you, works, or rests after a turn you stopped", () => {
    const g = grok();
    g.add(prompt("Add retries"), says("", ["c1", "Shell", { command: "npm test" }]));
    g.open([501, ID]);
    const at = (state: ProgramStatus["state"], app = "grok", message = "") => sessions(g, [["ttys001", [window(501)]]], { state, kind: "", app, message }).scan(NOW).sessions[0].activity(NOW);
    expect(at("blocked")).toEqual({ status: "input?", doing: "waiting for your answer · Shell: npm test" });
    expect(at("working")).toEqual({ status: "working", doing: "Shell: npm test" });
    expect(at("blocked", "grok", "Write hi to made.txt").doing).toBe("waiting for your answer · Write hi to made.txt");
    expect(at("working", "grok", "Thinking").doing).toBe("Thinking");
    expect(at("idle", "grok", "Turn complete").doing).not.toContain("Turn");
    expect(at("blocked", "other").status).toBe("working");
    const later = NOW + 10;
    const row = sessions(g, [["ttys001", [window(501)]]], { state: "idle", kind: "", app: "grok", message: "" });
    row.scan(NOW);
    expect(row.scan(later).sessions[0].activity(later)).toEqual({ status: "idle", doing: "waiting for input" });
  });

  it("leave out archived and old sessions, and show a window whatever Grok's files hold", () => {
    const g = grok();
    g.add(prompt("Hi"), says("Hello"));
    g.meta({ isArchived: true });
    expect(sessions(g, []).scan(NOW).sessions).toEqual([]);
    g.meta({ updatedAtMs: 1000 });
    expect(sessions(g, []).scan(NOW).sessions).toEqual([]);
    writeFileSync(join(g.root, "active_sessions.json"), "[{\"pid\": 501, \"session_id\": \"../../etc\"}, 7]");
    writeFileSync(join(g.dir, "session.sqlite"), "not a database");
    expect(sessions(g, [["ttys001", [window(501)]]]).scan(NOW).sessions.map((s) => s.sid)).toEqual(["grok:501"]);
    expect(new GrokFiles(join(g.root, "nowhere")).recent(0)).toEqual([]);
  });

  it("are looked for where GROK_HOME says, and named like the others", () => {
    expect([grokHome({ GROK_HOME: "/x/grok" }, "/home/me"), grokHome({}, "/home/me")]).toEqual(["/x/grok", "/home/me/.grok"]);
    expect([nameOf("Fix the Login bug!", ""), nameOf("", "Réparer le café"), nameOf("", "")]).toEqual(["fix-the-login-bug", "réparer-le-café", ""]);
  });
});
