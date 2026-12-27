import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionId } from "./claudeSessions";
import { DemoTerminal, scriptFor } from "./terminal";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

function open(cwd = "/tmp/terminall-app-demo-x/terminall-demo/acme-api") {
  const t = new DemoTerminal(cwd);
  let out = "";
  const exits: number[] = [];
  t.onData((d) => { out += d; });
  t.onExit(({ exitCode }) => exits.push(exitCode));
  return { t, exits, out: () => plain(out) };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("a demo terminal", () => {
  it("shows a prompt with only the folder's name, and runs nothing", () => {
    const { t, out } = open();
    t.write("rm -rf build\r");                     // typed before the prompt: it waits for it
    vi.advanceTimersByTime(200);
    expect(out()).toBe("acme-api % rm -rf build\r\nCommands don't run in the demo.\r\nacme-api % ");
    expect(out()).not.toMatch(/@|Users/);
  });

  it("plays a new session for `claude`, then takes messages without answering them", () => {
    const { t, out } = open();
    t.write("claude\r");
    vi.advanceTimersByTime(60_000);
    expect(out()).toContain("Claude Code · demo session");
    expect(out()).toContain("> Add a CSV export button to the orders page, with tests");
    expect(out()).toContain("42 passed");
    expect(out().endsWith("> ")).toBe(true);
    t.write("thanks\r");
    expect(out()).toContain("This demo session plays a script");
    t.write("/exit\r");
    expect(out().endsWith("acme-api % ")).toBe(true);
  });

  it("continues one of the demo's sessions where it stands", () => {
    const { t, out } = open("/tmp/x/terminall-demo/docs-site");
    t.write(`claude --resume ${sessionId(1)}\r`);
    vi.advanceTimersByTime(60_000);
    expect(out()).toContain("continues docs-site");
    expect(out()).toContain("Deploy a preview of the docs site?");
    expect(out()).toContain("Preview ready");
  });

  it("stops a session on Ctrl-C, echoes what terminALL prints, and ends on exit", async () => {
    const { t, out, exits } = open();
    t.write("codex\r");
    vi.advanceTimersByTime(1500);
    t.write("\x03");
    expect(out().endsWith("^C\r\nacme-api % ")).toBe(true);
    t.write("echo 'The demo signs nothing in or out.'\r");
    expect(out()).toContain("The demo signs nothing in or out.\r\nacme-api % ");
    t.write("exit\r");
    await vi.runAllTimersAsync();
    expect(exits).toEqual([0]);
  });

  it("wraps a reply at the terminal's width, between words", () => {
    const t = new DemoTerminal("/x/terminall-demo/acme-api", 40);
    let out = "";
    t.onData((d) => { out += d; });
    t.write("claude\r");
    vi.advanceTimersByTime(60_000);
    const text = plain(out);
    const replyLines = text.slice(text.indexOf("The orders page"), text.lastIndexOf("All 42 tests pass.") + 18).split("\r\n");
    expect(replyLines.length).toBeGreaterThan(3);
    for (const l of replyLines) expect(l.length).toBeLessThanOrEqual(38);
    expect(replyLines.join(" ")).toContain("the tests cover the header, escaping and an empty list.");
  });

  it("knows the commands terminALL types to start or continue an agent", () => {
    expect(scriptFor("ls", "/x")).toBeNull();
    expect(scriptFor("codex resume nope", "/x")![0]).toMatchObject({ out: expect.stringContaining("No demo session") });
  });
});
