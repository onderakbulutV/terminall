import { describe, expect, it } from "vitest";
import { closeWording } from "./closeWording";

describe("closing a session from the window", () => {
  it("says the agent stops and the conversation is kept, warning when it works or is a background job", () => {
    expect(closeWording({ name: "api", agent: "claude", status: "idle", background: false })).toEqual({
      title: "Close api?", body: "Claude Code stops in this session. Its conversation is kept, so you can continue it later.",
      confirm: "Close session", danger: true,
    });
    expect(closeWording({ name: "api", agent: "codex", status: "working", background: false }).body).toContain("It is working right now");
    expect(closeWording({ name: "api", agent: "claude", status: "idle", background: true }).body).toContain("stops this background job");
  });
});
