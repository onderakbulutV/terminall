// Codex rows: which process runs which thread, and their status. Everything is synthetic: a temporary Codex
// folder, a fake process table and fake screens.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readTail } from "../files";
import { DEFAULT_SETTINGS } from "../settings";
import { HOME, tempDir } from "../testing/fixtures";
import type { TtyProcess } from "../system/processes";
import { RAW_BUSY, RAW_IDLE, RAW_WAITING } from "../claude/session";
import { PAGINATED, T1, T2, writeNames, writeRollout } from "./fixtures";
import { parseQuestion } from "../questions/parse";
import { fingerprint } from "../questions/question";
import { CODEX_APPROVAL, CODEX_IDLE, PERMISSIONS, QUESTION, TWO_QUESTIONS, TYPED } from "./screenFixtures";
import { codexName, CodexSessions, type CodexScan } from "./sessions";

let home: string;

/** A Codex world: procs are [pid, tty, age in seconds, args]; screens are by tty (undefined: unreadable). */
class World {
  procs: [number, string, number, string][] = [];
  screens = new Map<string, string | undefined>();
  starts = new Map<number, string>();
  cwds = new Map<number, string>();
  readonly codex: CodexSessions;
  private clock = Date.now() / 1000;

  constructor(procs: [number, string, number, string][] = [], screens: Record<string, string> = {}) {
    this.procs = procs;
    for (const [tty, text] of Object.entries(screens)) this.screens.set(tty, text);
    this.codex = new CodexSessions(home, {
      read: readTail,
      processes: () => {
        const table = new Map<string, TtyProcess[]>();
        for (const [pid, tty, sec, args] of this.procs) {
          table.set(tty, [...(table.get(tty) ?? []), { pid, ppid: 1, pgid: pid, tpgid: pid, sec, args, name: "codex" }]);
        }
        return table;
      },
      workingDirs: (pids) => new Map(pids.map((p) => [p, this.cwds.get(p) ?? "/tmp/proj"])),
      screen: (tty) => (this.screens.has(tty) ? this.screens.get(tty) : ""),
      home: HOME,
      settings: DEFAULT_SETTINGS,
      readOtherPrompt: parseQuestion,
      processStarts: (pids) => new Map(pids.flatMap((p) => (this.starts.has(p) ? [[p, this.starts.get(p) ?? ""] as const] : []))),
    });
  }

  /** A scan a little later than the last one (every source is read again). */
  scan(): CodexScan {
    this.clock += 11;
    return this.codex.scan(this.clock);
  }
}

function find(scan: CodexScan, sid: string) {
  const s = scan.sessions.find((x) => x.sid === sid);
  if (!s) throw new Error(`no session ${sid}`);
  return s;
}

beforeEach(() => {
  home = join(tempDir(), "codex");
  mkdirSync(home);
});

describe("CodexSessions", () => {
  it("gives a codex process its thread", () => {
    writeRollout(home, T1, PAGINATED);
    writeNames(home, { [T1]: "Fix the login bug" });
    const scan = new World([[4100, "ttys007", 60, "codex"]]).scan();
    const s = find(scan, "codex:4100");
    expect([s.agent, s.live, s.tty, s.status, s.name, s.title]).toEqual(["codex", true, "ttys007", RAW_IDLE, "fix-the-login-bug", "Fix the login bug"]);
    expect(s.context()).toEqual({ used: 29980, window: 400000 });
    expect(scan.limits?.primary?.usedPercent).toBe(12);
    expect(scan.sessions).toHaveLength(1);                         // its thread isn't listed again as closed
    expect(s.resumeId).toBe(T1);                                   // continued by its thread, though listed by its process
  });

  it("follows the turn and the screen for the status", () => {
    writeRollout(home, T1, PAGINATED.slice(0, 7));                // a turn has started, a command is pending
    const world = new World([[4100, "ttys007", 60, "codex"]]);
    const s = find(world.scan(), "codex:4100");
    expect(s.status).toBe(RAW_BUSY);
    expect(s.activity(Date.now() / 1000).doing.endsWith("pytest -q tests/test_login.py")).toBe(true);
    world.screens.set("ttys007", CODEX_APPROVAL);                 // Codex asks before running it
    const scan = world.scan();
    expect(find(scan, "codex:4100").status).toBe(RAW_WAITING);
    expect(scan.questions.get("codex:4100")?.rows[0].label).toBe("Yes, proceed (y)");
  });

  it("shows a thread without a process as closed", () => {
    writeRollout(home, T1, PAGINATED);
    const s = find(new World().scan(), `codex:${T1}`);
    expect([s.live, s.status, s.agent, s.tty, s.pid, s.resumeId]).toEqual([false, "", "codex", "-", null, T1]);
    expect(s.context().window).toBe(400000);
  });

  it("shows a process before its first message without a thread", () => {
    const s = find(new World([[4100, "ttys007", 5, "codex"]]).scan(), "codex:4100");
    expect([s.live, s.main, s.name, s.status, s.resumeId]).toEqual([true, null, "proj", RAW_IDLE, ""]);
  });

  it("tells two processes in one folder apart only by their footers", () => {
    writeRollout(home, T1, PAGINATED);
    writeRollout(home, T2, PAGINATED);
    writeNames(home, { [T1]: "One", [T2]: "Two" });
    const procs: [number, string, number, string][] = [[4100, "ttys007", 60, "codex"], [4200, "ttys008", 60, "codex"]];
    const guess = new World(procs).scan();
    expect(find(guess, "codex:4100").main).toBeNull();           // can't tell them apart: no guess
    expect(find(guess, "codex:4200").main).toBeNull();
    const footer = (title: string) => `  GPT-6.2-Sol high · /tmp/proj · ${title}\n  ← for agents · ? for shortcuts\n`;
    const told = new World(procs, { ttys007: footer("Two"), ttys008: footer("One") }).scan();
    expect(find(told, "codex:4100").title).toBe("Two");
    expect(find(told, "codex:4200").title).toBe("One");
    expect(told.owners.get("codex:4100")?.owner).toBe(`codex:${T2}`);  // known for sure: the thread owns its tags
  });

  it("links a resumed thread by its id", () => {
    writeRollout(home, T1, PAGINATED, "/tmp/proj", Date.now() / 1000 - 3600);   // opened long before this process
    const world = new World([[4100, "ttys007", 60, `codex resume ${T1}`]]);
    world.starts.set(4100, "20261209173054");
    const scan = world.scan();
    expect(find(scan, "codex:4100").main?.path).toContain(T1);
    expect(scan.owners.get("codex:4100")).toEqual({ owner: `codex:${T1}`, durable: true });
    expect(scan.adoptions.get("codex-run:4100:20261209173054")).toBe(`codex:${T1}`);
  });

  it.each([PERMISSIONS, TWO_QUESTIONS, TYPED])("waits on a prompt terminALL can't answer (%#)", (screen) => {
    writeRollout(home, T1, PAGINATED.slice(0, 7));
    const scan = new World([[4100, "ttys007", 60, "codex"]], { ttys007: screen }).scan();
    expect(find(scan, "codex:4100").status).toBe(RAW_WAITING);
    expect(scan.questions.get("codex:4100")).toBeDefined();
  });

  it("waits on a prompt without any history", () => {
    const scan = new World([[4100, "ttys007", 60, "codex"]], { ttys007: QUESTION }).scan();
    const s = find(scan, "codex:4100");
    expect([s.main, s.status]).toEqual([null, RAW_WAITING]);
  });

  it("keeps the prompt of a screen that can't be read, and replaces an answered one", () => {
    writeRollout(home, T1, PAGINATED.slice(0, 7));
    const world = new World([[4100, "ttys007", 60, "codex"]], { ttys007: QUESTION });
    const first = world.scan().questions.get("codex:4100");
    world.screens.set("ttys007", undefined);                       // the terminal couldn't be read this time
    const kept = world.scan();
    expect(find(kept, "codex:4100").status).toBe(RAW_WAITING);
    expect(kept.questions.get("codex:4100")).toBe(first);
    world.screens.set("ttys007", QUESTION.replace("Which colour do you prefer?", "Which shape do you prefer?"));
    const next = world.scan().questions.get("codex:4100");
    expect(next?.context[1]).toBe("Which shape do you prefer?");
    expect(next && first && fingerprint(next) !== fingerprint(first)).toBe(true);
    world.screens.set("ttys007", CODEX_IDLE);                      // answered: Codex is back at its input box
    const done = world.scan();
    expect(done.questions.has("codex:4100")).toBe(false);
    expect(find(done, "codex:4100").status).toBe(RAW_BUSY);
  });

  it("forgets the prompt of a process that quit", () => {
    const world = new World([[4100, "ttys007", 60, "codex"]], { ttys007: QUESTION });
    expect(world.scan().questions.size).toBe(1);
    world.procs = [];
    const scan = world.scan();
    expect([scan.sessions.length, scan.questions.size]).toEqual([0, 0]);
  });

  it("asks for a process's folder once", () => {
    const asked: number[][] = [];
    const codex = new CodexSessions(home, {
      read: readTail, processes: () => new Map([["ttys007", [{ pid: 4100, ppid: 1, pgid: 1, tpgid: 1, sec: 9, args: "codex", name: "codex" }]]]),
      workingDirs: (pids) => (asked.push(pids), new Map(pids.map((p) => [p, "/tmp/proj"]))),
      screen: () => "", home: HOME, settings: DEFAULT_SETTINGS,
    });
    codex.scan(0);
    codex.scan(100);
    expect(asked).toEqual([[4100]]);
  });
});

describe("codexName", () => {
  it("makes a slug of the title, else uses the folder", () => {
    expect(codexName("Fix the login bug!", "/tmp/proj")).toBe("fix-the-login-bug");
    expect(codexName("A very long thread title that goes on and on", "")).toBe("a-very-long-thread-title-that-go");
    expect(codexName("", "/tmp/proj/")).toBe("proj");
    expect(codexName("…", "")).toBe("codex");
  });
});
