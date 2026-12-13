import { describe, expect, it } from "vitest";
import type { RowInfo } from "@shared/openNow";
import { CommandBarService } from "./commandBar";

const HOME = "/Users/test";
const ROW: RowInfo = { sid: "s-1", name: "api-refactor", agent: "codex", cwd: "/tmp/api", live: true, terminal: "t1" };
const service = () => new CommandBarService({
  home: HOME, clock: () => 1000, isDir: (p) => ["/tmp/api", "/tmp/api/sub", HOME].includes(p),
  row: async (sid) => (sid === "s-1" ? ROW : null),
});

describe("the command bar service", () => {
  it("acts on the selected row as the dashboard knows it", async () => {
    const bar = service();
    const run = async (text: string, sid: string | null) => (await bar.run(text, sid)).action;
    expect(await run("/focus", "s-1")).toEqual({ type: "focus", terminal: "t1", key: "s-1", name: "api-refactor", label: "" });
    expect(await run("/create claude sub", "s-1")).toEqual({ type: "create", mode: "claude", folder: "/tmp/api/sub", title: "" });
    expect(await run("/create term", null)).toEqual({ type: "create", mode: "terminal", folder: HOME, title: "" });
    expect(await run("/interrupt", "gone")).toMatchObject({ type: "notice", notice: { message: "The selected row has no open terminal" } });
  });

  it("closes after Enter on the empty field, and only then", async () => {
    const bar = service();
    expect(await bar.run("", "s-1")).toEqual({ action: { type: "none" }, pending: null });
    const ask = await bar.run("/close", "s-1");
    expect(ask.action).toMatchObject({ notice: { message: expect.stringContaining("Close api-refactor? Codex stops") } });
    expect(ask.pending).toEqual({ key: "s-1", name: "api-refactor" });
    expect(await bar.run("/", "s-1")).toMatchObject({ action: { type: "close", terminal: "t1" }, pending: null });
    await bar.run("/close", "s-1");
    expect(bar.cancel()?.message).toBe("/close cancelled — api-refactor stays open.");
    expect(await bar.confirm("s-1")).toEqual({ action: { type: "none" }, pending: null });
  });

  it("says so when the row can't be looked up", async () => {
    const bar = new CommandBarService({ home: HOME, isDir: () => true, row: async () => { throw new Error("The dashboard isn't running."); } });
    expect((await bar.run("/focus", "s-1")).action).toMatchObject({ notice: { severity: "error",
      message: "The command couldn't run: The dashboard isn't running." } });
    expect(await bar.complete("/cl", "s-1")).toEqual([{ value: "/close", label: "/close" }]);
  });

  it("completes folders from the selected row's", async () => {
    const items = await service().complete("/cr", "s-1");
    expect(items.map((i) => i.value)).toEqual(["/create terminal-session", "/create claude-session", "/create codex-session"]);
    expect(items[0].label).toBe("/create terminal-session");
  });
});
