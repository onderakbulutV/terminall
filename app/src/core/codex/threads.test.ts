import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOME, tempDir } from "../testing/fixtures";
import { parseEtime, parseLsofCwd, parseTtyPs, type TtyProcess } from "../system/processes";
import { attachTimes, codexHome, rolloutPaths, threadNames } from "./codexHome";
import { T1, T2, writeNames, writeRollout } from "./fixtures";
import { CodexOwners, windowOwner } from "./owners";
import { sameDir } from "./paths";
import { codexProcesses, footerTitle, match, threadId, type CodexProcess, type Thread } from "./threads";

const now = 1_800_000_000;

const proc = (pid: number, tty: string, args = "codex", cwd = "/tmp/proj", started = now - 60): CodexProcess =>
  ({ pid, tty, started, args, cwd });
const thread = (id: string, name = "", attached = now, cwd = "/tmp/proj"): Thread =>
  ({ id, path: `/x/rollout-2026-12-02T13-10-53-${id}.jsonl`, cwd, attached, name });

describe("footerTitle", () => {
  it("reads the thread title after the folder in Codex's footer", () => {
    const screen = "› Ask Codex to do anything\n\n  GPT-6.2-Sol high · /tmp/proj · Plan the release · v2\n  ← for agents\n";
    expect(footerTitle(screen, "/tmp/proj", HOME)).toBe("Plan the release · v2");
    expect(footerTitle("nothing here", "/tmp/proj", HOME)).toBe("");
    const home = "  GPT-6.2-Sol high · ~/Projects/app · Plan the release\n";
    expect(footerTitle(home, `${HOME}/Projects/app`, HOME)).toBe("Plan the release");
    const short = "  GPT-6.2-Sol high · /private/tmp/…/scratch/app · Fix it\n";
    expect(footerTitle(short, "/private/tmp/a/b/scratch/app", HOME)).toBe("Fix it");
    expect(footerTitle(short, "/private/tmp/a/b/other/app2", HOME)).toBe("");
  });
});

describe("match", () => {
  it("links a resumed process by the thread id on its command line", () => {
    const m = match([proc(4100, "ttys007", `codex resume ${T1}`)], [thread(T1, "", now - 3600)], new Map());
    expect(m.threads.get(4100)).toBe(T1);
    expect(m.how.get(4100)).toBe("id");
  });

  it("links the only codex in a folder to the thread attached most recently since it started", () => {
    const threads = [thread(T1, "", now - 30), thread(T2, "", now - 10)];
    const m = match([proc(4100, "ttys007")], threads, new Map());
    expect([m.threads.get(4100), m.how.get(4100)]).toEqual([T2, "folder"]);
    const old = match([proc(4100, "ttys007")], [thread(T1, "", now - 3600)], new Map());
    expect(old.threads.size).toBe(0);                              // opened long before this process started
  });

  it("tells two processes in one folder apart only by their footers", () => {
    const procs = [proc(4100, "ttys007"), proc(4200, "ttys008")];
    const threads = [thread(T1, "One"), thread(T2, "Two")];
    expect(match(procs, threads, new Map()).threads.size).toBe(0);   // no guess
    const m = match(procs, threads, new Map([["ttys007", "Two"], ["ttys008", "One"]]));
    expect([m.threads.get(4100), m.threads.get(4200)]).toEqual([T2, T1]);
    expect(m.how.get(4100)).toBe("title");
  });

  it("compares folders through their symlinks", () => {
    expect(sameDir("/tmp/proj", "/private/tmp/proj")).toBe(true);
    expect(sameDir("/tmp/proj", "/tmp/other")).toBe(false);
    expect(sameDir("", "")).toBe(false);
  });
});

describe("codex processes", () => {
  const p = (pid: number, name: string, args: string, sec = 30): TtyProcess =>
    ({ pid, ppid: 1, pgid: pid, tpgid: pid, sec, args, name });

  it("keeps one codex per tty, not Codex's app server", () => {
    const table = new Map([
      ["ttys007", [p(1, "zsh", "-zsh"), p(9, "codex", "codex", 60), p(7, "codex", "codex resume x", 50)]],
      ["ttys008", [p(3, "codex", "codex app-server")]],
    ]);
    expect(codexProcesses(table, now)).toEqual([{ pid: 7, tty: "ttys007", started: now - 50, args: "codex resume x", cwd: "" }]);
  });

  it("parses ps and lsof output", () => {
    const out = [
      "  101     1   101   205   01:02:03 ttys007  -zsh",
      "  205   101   205   205      12:05 ttys007  /opt/bin/codex resume  abc",
      "  300     1   300     0 2-00:00:01 ??       /usr/sbin/daemon",
    ].join("\n");
    const table = parseTtyPs(out);
    expect([...table.keys()]).toEqual(["ttys007"]);
    expect(table.get("ttys007")).toEqual([
      { pid: 101, ppid: 1, pgid: 101, tpgid: 205, sec: 3723, args: "-zsh", name: "zsh" },
      { pid: 205, ppid: 101, pgid: 205, tpgid: 205, sec: 725, args: "/opt/bin/codex resume  abc", name: "codex" }]);
    expect(parseEtime("2-00:00:01")).toBe(172801);
    expect(parseEtime("bad")).toBe(0);
    expect(parseLsofCwd("p205\nfcwd\nn/tmp/proj\np300\nfcwd\nn/tmp/other\n")).toEqual(new Map([[205, "/tmp/proj"], [300, "/tmp/other"]]));
  });
});

describe("Codex's folder", () => {
  it("finds recent rollouts, thread titles and attach times", () => {
    const home = tempDir();
    const path = writeRollout(home, T1, ['{"timestamp":"x","type":"session_meta","payload":{}}'], "/tmp/proj", now - 5);
    mkdirSync(join(home, "sessions", "2026", "12", "03"), { recursive: true });
    writeNames(home, { [T1]: "Old title" });
    writeNames(home, { [T1]: "New title", [T2]: "Other" });
    expect(rolloutPaths(home, Date.now() / 1000 - 60)).toEqual([path]);
    expect(rolloutPaths(home, Date.now() / 1000 + 60)).toEqual([]);
    expect(threadNames(home)).toEqual(new Map([[T1, "New title"], [T2, "Other"]]));
    expect(attachTimes(home).get(T1)).toBeCloseTo(now - 5, 0);
    expect(threadId(path)).toBe(T1);
    expect(threadId("/x/notes.jsonl")).toBe("");
    expect(threadNames(join(home, "missing")).size).toBe(0);
    expect(codexHome({ CODEX_HOME: "/x/codex" }, HOME)).toBe("/x/codex");
    expect(codexHome({}, HOME)).toBe(`${HOME}/.codex`);
  });
});

describe("CodexOwners", () => {
  it("lets a thread known for sure own a window's tags until another thread is matched", () => {
    const owners = new CodexOwners();
    const adoptions = new Map<string, string>();
    expect(owners.owner(4100, "20261209173054", T1, "folder", adoptions)).toEqual(windowOwner(4100, "20261209173054"));
    expect(owners.owner(4100, "20261209173054", T1, "title", adoptions)).toEqual({ owner: `codex:${T1}`, durable: true });
    expect(adoptions.get("codex-run:4100:20261209173054")).toBe(`codex:${T1}`);
    // a prompt hides the footer: no thread is matched, the owner stays
    expect(owners.owner(4100, "20261209173054", "", undefined, new Map()).owner).toBe(`codex:${T1}`);
    // /new in the same window: a guess at another thread ends it
    expect(owners.owner(4100, "20261209173054", T2, "folder", new Map()).owner).toBe("codex-run:4100:20261209173054");
    expect(windowOwner(4100, "")).toEqual({ owner: "codex-run:4100", durable: false });
  });
});
