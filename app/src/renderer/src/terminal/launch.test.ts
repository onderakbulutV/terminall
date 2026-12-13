import { describe, expect, it } from "vitest";
import { launchIn } from "./launch";

describe("a new terminal's launch", () => {
  it("starts Claude Code or Codex in the folder, or just a shell", () => {
    expect(launchIn("/w", "claude")).toEqual({ cwd: "/w", agent: "claude" });
    expect(launchIn("/w", "codex")).toEqual({ cwd: "/w", agent: "codex" });
    expect(launchIn("/w", "terminal")).toEqual({ cwd: "/w", agent: undefined });
  });
});
