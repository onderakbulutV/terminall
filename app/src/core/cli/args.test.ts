import { describe, expect, it } from "vitest";
import { oneOffFrom } from "./args";

// what Electron's process.argv looks like: the app, maybe its folder, then what was typed (and Chromium's switches)
const run = (...typed: string[]) => oneOffFrom(["/Applications/terminALL.app/Contents/MacOS/terminALL", ...typed]);

describe("the command line's one-off jobs", () => {
  it("open the window when none is asked for", () => {
    expect(run()).toBeNull();
    expect(run("--demo", "--remote-debugging-port=9222")).toBeNull();
    expect(oneOffFrom(["electron", ".", "--demo"])).toBeNull();
  });

  it("read --report with today as its default day", () => {
    expect(run("--report")).toEqual({ kind: "report", day: "today", project: null });
    expect(run("--report", "2026-11-18")).toEqual({ kind: "report", day: "2026-11-18", project: null });
    expect(run("--report=2026-11-18")).toEqual({ kind: "report", day: "2026-11-18", project: null });
    expect(run("--report", "--demo")).toEqual({ kind: "report", day: "today", project: null });
    expect(oneOffFrom(["electron", ".", "--demo", "--report", "today"])).toEqual({ kind: "report", day: "today", project: null });
  });

  it("read --project with --report, and refuse it alone", () => {
    expect(run("--report", "today", "--project", "acme-api")).toEqual({ kind: "report", day: "today", project: "acme-api" });
    expect(run("--project=docs-site", "--report")).toEqual({ kind: "report", day: "today", project: "docs-site" });
    expect(run("--project", "acme-api")).toEqual({ kind: "error",
      message: "--project goes with --report, e.g. --report today --project acme-api" });
    expect(run("--report", "--project")).toMatchObject({ kind: "error" });
  });

  it("read --json, with --all for closed sessions too", () => {
    expect(run("--json")).toEqual({ kind: "json", all: false });
    expect(run("--all", "--json")).toEqual({ kind: "json", all: true });
    expect(run("--all")).toBeNull();
  });
});
