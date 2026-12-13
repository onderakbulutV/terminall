import { describe, expect, it } from "vitest";
import { notice, type CommandAction } from "@shared/commandBar";
import { perform, type TerminalHands } from "./commandActions";
import { completionStep, cycle } from "./completion";

const HOME = "/Users/test";

function hands(open: string[] = ["t1"]) {
  const calls: unknown[][] = [];
  const h: TerminalHands = {
    open: (launch, name) => { calls.push(["open", launch, name]); return name || "Terminal 4"; },
    has: (id) => open.includes(id),
    show: (id) => calls.push(["show", id]),
    write: (id, data) => calls.push(["write", id, data]),
    close: (id) => calls.push(["close", id]),
    restart: () => calls.push(["restart"]),
  };
  return { h, calls };
}

const target = { terminal: "t1", key: "s-1", name: "api", label: "Terminal 1" };

describe("carrying out a command", () => {
  it("opens a terminal, starting the agent there", () => {
    const { h, calls } = hands();
    const said = perform({ type: "create", mode: "codex", folder: `${HOME}/work`, title: "" }, h, HOME);
    expect(calls).toEqual([["open", { cwd: `${HOME}/work`, agent: "codex" }, ""]]);
    expect(said[0].message).toBe("★ New Codex session opened: Terminal 4 · ~/work");
    perform({ type: "create", mode: "terminal", folder: "/tmp", title: "logs" }, h, HOME);
    expect(calls[1]).toEqual(["open", { cwd: "/tmp", agent: undefined }, "logs"]);
  });

  it("interrupts, shows and closes the row's terminal", () => {
    const { h, calls } = hands();
    expect(perform({ type: "interrupt", ...target }, h, HOME)[0].message).toBe("⌃C sent to api");
    expect(perform({ type: "focus", ...target }, h, HOME)).toEqual([]);
    expect(perform({ type: "close", ...target }, h, HOME)[0].message).toBe("■ Closed api (Terminal 1)");
    expect(calls).toEqual([["write", "t1", "\x03"], ["show", "t1"], ["close", "t1"]]);
  });

  it("says when the terminal closed meanwhile", () => {
    const { h, calls } = hands([]);
    expect(perform({ type: "close", ...target }, h, HOME)[0]).toMatchObject({ severity: "error",
      message: "Could not close api: api's terminal is no longer open." });
    expect(calls).toEqual([]);
  });

  it("shows notices, and restarts after saying so", () => {
    const { h, calls } = hands();
    const help: CommandAction = { type: "notice", notice: notice("help", "information", 15) };
    expect(perform(help, h, HOME)).toEqual([help.notice]);
    expect(perform({ type: "restart", notice: notice("Restarting terminALL…") }, h, HOME)[0].message).toBe("Restarting terminALL…");
    expect(calls).toEqual([["restart"]]);
    expect(perform({ type: "none" }, h, HOME)).toEqual([]);
  });
});

describe("Tab completion", () => {
  const items = (...values: string[]) => values.map((value) => ({ value, label: value }));
  it("fills one candidate, or the common start of several and lists them", () => {
    expect(completionStep([], "/x")).toEqual({});
    expect(completionStep(items("/close"), "/cl")).toEqual({ fill: "/close" });
    const many = items("/create terminal-session", "/create claude-session");
    expect(completionStep(many, "/cr")).toEqual({ fill: "/create ", menu: many });
    expect(completionStep(many, "/create ")).toEqual({ menu: many });
  });

  it("moves round the list's ends", () => {
    expect(cycle(2, 1, 3)).toBe(0);
    expect(cycle(0, -1, 3)).toBe(2);
    expect(cycle(0, 1, 0)).toBe(0);
  });
});
