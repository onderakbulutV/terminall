import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import { continueWording, resumeIdOf } from "./continueHere";

const row = (agent: "claude" | "codex", sid: string, extra: Partial<SessionRow> = {}) => ({ agent, sid, name: "api-refactor", status: "idle", ...extra }) as SessionRow;
const uuid = "3f2a9c1e-7b4d-4e8a-9f00-1234567890ab";

describe("continuing a session here", () => {
  it("continues Claude Code by its session id and Codex by its thread id", () => {
    expect(resumeIdOf(row("claude", uuid))).toBe(uuid);
    expect(resumeIdOf(row("codex", `codex:${uuid}`))).toBe(uuid);
  });

  it("can't continue a Codex session known only by its process, or an id unsafe to type", () => {
    expect(resumeIdOf(row("codex", "codex:51004"))).toBeNull();
    expect(resumeIdOf(row("claude", "x; rm -rf ~"))).toBeNull();
  });

  it("says to quit it in the other terminal first, and warns when it is working", () => {
    expect(continueWording(row("claude", uuid)).body).toContain("Quit it in the other terminal first");
    expect(continueWording(row("claude", uuid, { status: "working" })).body).toContain("It is working right now");
  });
});
