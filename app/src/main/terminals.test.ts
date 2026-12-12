import { describe, expect, it } from "vitest";
import { TerminalService, validSize, type Pty } from "./terminals";

/** A pseudo-terminal that records what it was asked, and can print or end on demand. */
class FakePty implements Pty {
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
  const output: [string, string][] = [];
  const exits: [string, number][] = [];
  const service = new TerminalService(
    (size) => { sizes.push(size); const pty = new FakePty(); ptys.push(pty); return pty; },
    { data: (id, data) => output.push([id, data]), exit: (id, code) => exits.push([id, code]) },
  );
  return { service, ptys, sizes, output, exits };
}

describe("TerminalService", () => {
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

describe("validSize", () => {
  it("keeps whole numbers from 1 to 1000, whatever it is sent", () => {
    expect(validSize({ cols: 80.7, rows: 24 })).toEqual({ cols: 80, rows: 24 });
    expect(validSize({ cols: 0, rows: -5 })).toEqual({ cols: 1, rows: 1 });
    expect(validSize({ cols: 99999, rows: Number.NaN })).toEqual({ cols: 1000, rows: 1 });
  });
});
