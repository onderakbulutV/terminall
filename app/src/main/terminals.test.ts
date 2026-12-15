import { describe, expect, it } from "vitest";
import { tmpdir } from "node:os";
import { TerminalService, validLaunch, validSize, type Pty } from "./terminals";

/** A pseudo-terminal that records what it was asked, and can print or end on demand. */
class FakePty implements Pty {
  static next = 100;
  readonly pid = FakePty.next++;
  written: string[] = [];
  size: [number, number] = [0, 0];
  killed = false;
  private dataListener: (data: string) => void = () => {};
  private exitListener: (event: { exitCode: number }) => void = () => {};

  write(data: string) { this.written.push(data); }
  resize(cols: number, rows: number) { this.size = [cols, rows]; }
  kill() { this.killed = true; }
  onData(listener: (data: string) => void) { this.dataListener = listener; }
  onExit(listener: (event: { exitCode: number }) => void) { this.exitListener = listener; }
  print(data: string) { this.dataListener(data); }
  end(exitCode: number) { this.exitListener({ exitCode }); }
}

function setup() {
  const ptys: FakePty[] = [];
  const sizes: { cols: number; rows: number }[] = [];
  const folders: (string | undefined)[] = [];
  const output: [string, string][] = [];
  const exits: [string, number][] = [];
  const changes: string[][] = [];
  const service: TerminalService = new TerminalService(
    (size, cwd) => { sizes.push(size); folders.push(cwd); const pty = new FakePty(); ptys.push(pty); return pty; },
    { data: (id, data) => output.push([id, data]), exit: (id, code) => exits.push([id, code]), changed: () => changes.push(service.shells().map((s) => s.id)) },
  );
  return { service, ptys, sizes, folders, output, exits, changes };
}

describe("TerminalService", () => {
  it("gathers a terminal's output for a moment and passes it on as one piece, the last before its end", async () => {
    const output: [string, string][] = [];
    const events: string[] = [];
    const ptys: FakePty[] = [];
    const service = new TerminalService(() => { const pty = new FakePty(); ptys.push(pty); return pty; },
      { data: (id, data) => { output.push([id, data]); events.push(`data ${id}`); }, exit: (id) => events.push(`exit ${id}`), changed: () => undefined },
      undefined, 5);
    service.open("a", { cols: 80, rows: 24 });
    service.open("b", { cols: 80, rows: 24 });
    ptys[0].print("one ");
    ptys[0].print("two");
    ptys[1].print("$ ");
    expect(output).toEqual([]);
    await new Promise((r) => setTimeout(r, 20));
    expect(output).toEqual([["a", "one two"], ["b", "$ "]]);
    ptys[1].print("bye");
    ptys[1].end(0);
    expect(events.slice(-2)).toEqual(["data b", "exit b"]);
    ptys[0].print("lost");
    service.close("a");                                    // closed: what it was still gathering isn't sent
    await new Promise((r) => setTimeout(r, 20));
    expect(output.at(-1)).toEqual(["b", "bye"]);
  });

  it("opens a shell at the window's size and passes its output on, by terminal", () => {
    const { service, ptys, sizes, output } = setup();
    service.open("a", { cols: 100, rows: 30 });
    service.open("b", { cols: 80, rows: 24 });
    ptys[1].print("$ ");
    expect(sizes).toEqual([{ cols: 100, rows: 30 }, { cols: 80, rows: 24 }]);
    expect(output).toEqual([["b", "$ "]]);
  });

  it("writes and resizes only the terminal it is told", () => {
    const { service, ptys } = setup();
    service.open("a", { cols: 80, rows: 24 });
    service.open("b", { cols: 80, rows: 24 });
    service.write("b", "ls\r");
    service.resize("a", { cols: 120, rows: 40 });
    expect(ptys[0].written).toEqual([]);
    expect(ptys[1].written).toEqual(["ls\r"]);
    expect(ptys[0].size).toEqual([120, 40]);
  });

  it("ends the shell when its terminal closes, and every shell when the window goes", () => {
    const { service, ptys } = setup();
    service.open("a", { cols: 80, rows: 24 });
    service.open("b", { cols: 80, rows: 24 });
    service.close("a");
    expect(ptys[0].killed).toBe(true);
    expect(service.count).toBe(1);
    service.closeAll();
    expect(ptys[1].killed).toBe(true);
    expect(service.count).toBe(0);
  });

  it("reports a shell that ended by itself, and forgets it", () => {
    const { service, ptys, exits } = setup();
    service.open("a", { cols: 80, rows: 24 });
    ptys[0].end(0);
    expect(exits).toEqual([["a", 0]]);
    expect(service.count).toBe(0);
    service.write("a", "ignored");                    // nothing left to write to
    expect(ptys[0].written).toEqual([]);
  });

  it("refuses a bad or reused id", () => {
    const { service } = setup();
    expect(() => service.open("../x", { cols: 80, rows: 24 })).toThrow();
    service.open("a", { cols: 80, rows: 24 });
    expect(() => service.open("a", { cols: 80, rows: 24 })).toThrow();
  });
});

describe("TerminalService shells", () => {
  it("lists each terminal's shell, and says when the list changes", () => {
    const { service, ptys, changes } = setup();
    service.open("a", { cols: 80, rows: 24 });
    service.open("b", { cols: 80, rows: 24 });
    expect(service.shells()).toEqual([{ id: "a", pid: ptys[0].pid }, { id: "b", pid: ptys[1].pid }]);
    service.close("a");
    ptys[1].end(0);
    expect(changes).toEqual([["a"], ["a", "b"], ["b"], []]);
  });
});

describe("launching an agent", () => {
  it("opens the shell in the folder and starts the agent in it", () => {
    const { service, ptys, folders } = setup();
    service.open("a", { cols: 80, rows: 24 }, { cwd: "/tmp", agent: "claude" });
    service.open("b", { cols: 80, rows: 24 });
    expect(folders).toEqual(["/tmp", undefined]);
    expect(ptys[0].written).toEqual(["claude\r"]);
    expect(ptys[1].written).toEqual([]);
  });

  it("takes only an existing absolute folder and a known agent", () => {
    const real = tmpdir();
    expect(validLaunch({ cwd: real, agent: "codex" })).toEqual({ cwd: real, agent: "codex" });
    expect(validLaunch({ cwd: "relative/path", agent: "rm -rf /" })).toEqual({ cwd: undefined, agent: undefined });
    expect(validLaunch({ cwd: "/no/such/folder", agent: "toString" })).toEqual({ cwd: undefined, agent: undefined });
    expect(validLaunch(null)).toEqual({ cwd: undefined, agent: undefined });
  });

  it("types one of terminALL's own jobs, and nothing the window makes up", () => {
    const { service, ptys } = setup();
    service.open("a", { cols: 80, rows: 24 }, validLaunch({ task: "github-sign-in" }));
    expect(ptys[0].written).toEqual(["gh auth login --hostname github.com --git-protocol https --web && gh auth setup-git\r"]);
    expect(validLaunch({ task: "rm -rf /" })).toEqual({ cwd: undefined, agent: undefined });
    expect(validLaunch({ task: "constructor" })).toEqual({ cwd: undefined, agent: undefined });
    expect(validLaunch({ agent: "claude", task: "github-sign-in" })).toEqual({ cwd: undefined, agent: "claude" });
  });

  it("continues a session by its id, typed only when the id is safe to type", () => {
    const { service, ptys } = setup();
    const id = "3f2a9c1e-7b4d-4e8a-9f00-1234567890ab";
    service.open("a", { cols: 80, rows: 24 }, validLaunch({ agent: "claude", resume: id }));
    service.open("b", { cols: 80, rows: 24 }, validLaunch({ agent: "codex", resume: id }));
    expect(ptys[0].written).toEqual([`claude --resume ${id}\r`]);
    expect(ptys[1].written).toEqual([`codex resume ${id}\r`]);
    for (const bad of ["abc; rm -rf ~", "$(reboot)", "short", "a".repeat(80), 42]) {
      expect(validLaunch({ agent: "claude", resume: bad })).toEqual({ cwd: undefined, agent: "claude" });
    }
    expect(validLaunch({ resume: id })).toEqual({ cwd: undefined, agent: undefined });
  });
});

describe("the screen mirror", () => {
  it("gets every terminal's output, size and end", () => {
    const calls: string[] = [];
    const mirror = {
      open: (id: string, s: { cols: number }) => calls.push(`open ${id} ${s.cols}`),
      write: (id: string, d: string) => calls.push(`write ${id} ${d}`),
      resize: (id: string, s: { cols: number }) => calls.push(`resize ${id} ${s.cols}`),
      close: (id: string) => calls.push(`close ${id}`),
    };
    const ptys: Pty[] = [];
    const service = new TerminalService((): Pty => {
      let print: (d: string) => void = () => {};
      const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData: (l: (d: string) => void) => { print = l; }, onExit() {},
        print: (d: string) => print(d) };
      ptys.push(pty);
      return pty;
    }, { data() {}, exit() {}, changed() {} }, mirror);
    service.open("a", { cols: 80, rows: 24 });
    (ptys[0] as unknown as { print(d: string): void }).print("$ ");
    service.resize("a", { cols: 100, rows: 30 });
    service.close("a");
    expect(calls).toEqual(["open a 80", "write a $ ", "resize a 100", "close a"]);
  });
});

describe("validSize", () => {
  it("keeps whole numbers from 1 to 1000, whatever it is sent", () => {
    expect(validSize({ cols: 80.7, rows: 24 })).toEqual({ cols: 80, rows: 24 });
    expect(validSize({ cols: 0, rows: -5 })).toEqual({ cols: 1, rows: 1 });
    expect(validSize({ cols: 99999, rows: Number.NaN })).toEqual({ cols: 1000, rows: 1 });
  });
});
