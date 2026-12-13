import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { HOME, tempDir } from "../testing/fixtures";
import { CommandBar, resultNotice, type Selection } from "./commandBar";
import { commonPrefix, complete, displayName } from "./completion";
import { isNotice, parseCommand } from "./parse";
import { shlexSplit } from "./shlex";

const ROW: Selection = { key: "term:t5", name: "⌨ api", terminal: "t5", folder: "/tmp", isAgent: false, agent: "claude" };

let now = 1_000_000;
let dir: string;
const bar = () => new CommandBar({ home: HOME, clock: () => now, isDir: (p) => p === "/tmp" || p.startsWith(dir) });

beforeEach(() => {
  now = 1_000_000;
  dir = tempDir();
});

describe("parseCommand", () => {
  it.each([
    ["/help", { name: "help" }],
    ["help", { name: "help" }],
    ["/focus", { name: "focus" }],
    ["/close", { name: "close" }],
    ["/interrupt", { name: "interrupt" }],
    ["/restart", { name: "restart" }],
    ["/create terminal-session", { name: "create", mode: "terminal", path: null, title: "" }],
    ["/create claude-session ~/proj --name api", { name: "create", mode: "claude", path: "~/proj", title: "api" }],
    ["/create term '/tmp/a b' -n x", { name: "create", mode: "terminal", path: "/tmp/a b", title: "x" }],
    ["/create term /tmp/a\\ b", { name: "create", mode: "terminal", path: "/tmp/a b", title: "" }],
    ["/create codex-session ~/proj", { name: "create", mode: "codex", path: "~/proj", title: "" }],
    ["/create codex", { name: "create", mode: "codex", path: null, title: "" }],
  ])("parses %s", (raw, expected) => {
    expect(parseCommand(raw)).toEqual(expected);
  });

  it.each([["/create", "warning"], ["/nope", "warning"], ["/create 'x", "error"]])("reports %s", (raw, severity) => {
    const result = parseCommand(raw);
    expect(isNotice(result) && result.severity).toBe(severity);
  });

  it("splits words as a POSIX shell does", () => {
    expect(shlexSplit(`a 'b c'd "e \\" \\x" f\\ g ''`)).toEqual(["a", "b cd", 'e " \\x', "f g", ""]);
    expect(() => shlexSplit("a\\")).toThrow("No escaped character");
    expect(() => shlexSplit('"open')).toThrow("No closing quotation");
  });
});

describe("CommandBar", () => {
  it("creates a terminal in the folder", () => {
    const action = bar().run(`/create terminal-session ${dir} --name api`, ROW);
    expect(action).toEqual({ type: "create", mode: "terminal", folder: dir, title: "api" });
    expect(resultNotice(action, { ok: true, detail: "t42" }, HOME)?.message).toContain("★ New terminal opened: t42");
    expect(resultNotice(action, { ok: false, detail: "no shell" }, HOME)).toMatchObject({ severity: "error", message: "Could not open: no shell" });
  });

  it("reads a relative folder from the selected row's, and ~ as home", () => {
    mkdirSync(join(dir, "sub"));
    expect(bar().run("/create term sub", { ...ROW, folder: dir })).toMatchObject({ folder: join(dir, "sub") });
    expect(bar().run("/create term ~/x", ROW)).toMatchObject({ type: "notice", notice: { message: "Folder not found: /Users/test/x" } });
  });

  it("refuses a missing folder", () => {
    const action = bar().run("/create terminal-session /does/not/exist", ROW);
    expect(action.type === "notice" && action.notice.message).toContain("Folder not found");
  });

  it("needs a row with a terminal for the terminal commands", () => {
    const noTerminal: Selection = { ...ROW, key: "s-1", name: "old", terminal: null };
    for (const cmd of ["/focus", "/interrupt", "/close"]) {
      expect(bar().run(cmd, noTerminal)).toMatchObject({ type: "notice", notice: { severity: "warning" } });
    }
  });

  it("focuses and interrupts the selected terminal", () => {
    const b = bar();
    expect(b.run("/focus", ROW)).toEqual({ type: "focus", terminal: "t5", key: "term:t5", name: "⌨ api" });
    const interrupt = b.run("/interrupt", ROW);
    expect(interrupt).toEqual({ type: "interrupt", terminal: "t5", key: "term:t5", name: "⌨ api" });
    expect(resultNotice(interrupt, { ok: true, detail: "" }, HOME)?.message).toBe("⌃C sent to ⌨ api");
  });

  it("only asks the app to restart", () => {
    expect(bar().run("/restart", ROW)).toMatchObject({ type: "restart", notice: { message: "Restarting terminALL…" } });
    expect(bar().run("/help", ROW)).toMatchObject({ type: "notice", notice: { title: "terminALL", timeout: 15 } });
    expect(bar().run("   ", ROW)).toEqual({ type: "none" });
  });

  it("closes only after a confirmation", () => {
    const b = bar();
    const ask = b.run("/close", ROW);
    expect(ask).toMatchObject({ type: "notice", notice: { severity: "warning" } });
    expect(b.isClosePending()).toBe(true);
    const close = b.confirm(ROW);
    expect(close).toEqual({ type: "close", terminal: "t5", key: "term:t5", name: "⌨ api" });
    expect(resultNotice(close, { ok: true, detail: "" }, HOME)?.message).toBe("■ Closed ⌨ api (t5)");
    expect(b.confirm(ROW)).toEqual({ type: "none" });                         // nothing pending any more
  });

  it("drops a /close on Esc, a new selection or after a while", () => {
    const b = bar();
    b.run("/close", ROW);
    expect(b.cancel()?.message).toContain("cancelled");
    expect(b.confirm(ROW)).toEqual({ type: "none" });
    b.run("/close", ROW);
    const other: Selection = { ...ROW, key: "s-1", name: "demo", terminal: "t1" };
    expect(b.confirm(other)).toMatchObject({ notice: { message: expect.stringContaining("selection changed") } });
    b.run("/close", ROW);
    now += 31;
    expect(b.confirm(ROW)).toMatchObject({ notice: { message: expect.stringContaining("expired") } });
  });

  it("names the terminal by its tab when the app gives one", () => {
    const b = bar();
    const labelled: Selection = { ...ROW, label: "Terminal 3" };
    const ask = b.run("/close", labelled);
    expect(ask.type === "notice" && ask.notice.message).toContain("Close ⌨ api (Terminal 3)?");
    const close = b.confirm(labelled);
    expect(close).toEqual({ type: "close", terminal: "t5", key: "term:t5", name: "⌨ api", label: "Terminal 3" });
    expect(resultNotice(close, { ok: true, detail: "" }, HOME)?.message).toBe("■ Closed ⌨ api (Terminal 3)");
  });

  it("names no terminal when the app says its tab already shows the row", () => {
    const b = bar();
    const ask = b.run("/close", { ...ROW, label: "" });
    expect(ask.type === "notice" && ask.notice.message).toMatch(/^Close ⌨ api\? its running program stops/);
    expect(resultNotice(b.confirm({ ...ROW, label: "" }), { ok: true, detail: "" }, HOME)?.message).toBe("■ Closed ⌨ api");
  });

  it("opens a Codex session too", () => {
    const action = bar().run(`/create codex-session ${dir}`, ROW);
    expect(action).toEqual({ type: "create", mode: "codex", folder: dir, title: "" });
    expect(resultNotice(action, { ok: true, detail: "Terminal 2" }, HOME)?.message).toContain("★ New Codex session opened: Terminal 2");
  });

  it("says what stops when an agent's terminal closes", () => {
    const ask = bar().run("/close", { ...ROW, isAgent: true, agent: "codex" });
    expect(ask.type === "notice" && ask.notice.message).toContain("Codex stops and its terminal closes");
  });
});

describe("completion", () => {
  it("completes command names", () => {
    expect(complete("/cr", "/", HOME)).toEqual(["/create terminal-session", "/create claude-session", "/create codex-session"]);
    expect(commonPrefix(complete("/cr", "/", HOME))).toBe("/create ");
    expect(complete("/cl", "/", HOME)).toEqual(["/close"]);
    expect(complete("cl", "/", HOME)).toEqual(["/close"]);                    // the leading slash is optional
    expect(complete("/close", "/", HOME)).toEqual([]);                        // nothing to add
    expect(complete("/zzz", "/", HOME)).toEqual([]);
  });

  it("completes folders shell-style", () => {
    for (const name of ["alpha", "alps", "My Projects", ".hidden"]) mkdirSync(join(dir, name));
    writeFileSync(join(dir, "afile.txt"), "");
    symlinkSync(join(dir, "alpha"), join(dir, "alink"));
    const head = "/create terminal-session ";
    expect(complete(head + "al", dir, HOME)).toEqual([head + "alink/", head + "alpha/", head + "alps/"]);
    expect(complete(head + "My", dir, HOME)).toEqual([head + "My\\ Projects/"]);        // spaces escaped for parsing
    expect(complete(head + ".h", dir, HOME)).toEqual([head + ".hidden/"]);              // hidden only when asked for
    expect(complete(head + `${dir}/My`, "/", HOME)).toEqual([head + `${dir}/My\\ Projects/`]);
    expect(complete(head + "x --name ", dir, HOME)).toEqual([]);                        // past the folder argument
    expect(complete(head + "~/al", "/", dir)).toEqual([head + "~/alink/", head + "~/alpha/", head + "~/alps/"]);
    expect(complete("/create codex-session al", dir, HOME)).toEqual(["/create codex-session alink/", "/create codex-session alpha/",
      "/create codex-session alps/"]);
  });

  it("shows short names in the menu", () => {
    expect(displayName("/create terminal-session ~/My\\ Projects/")).toBe("My Projects/");
    expect(displayName("/close")).toBe("/close");
  });
});
