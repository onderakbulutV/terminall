import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import { closeQuestion } from "./closeQuestion";

const row = (extra: Partial<SessionRow>) => ({ sid: "s", name: "api-refactor", agent: "claude", live: true, terminal: "t1", ...extra }) as SessionRow;

describe("closing a tab", () => {
  it("asks first only for a terminal with a session still running in it", () => {
    expect(closeQuestion({ id: "t1", kind: "terminal" }, [row({})])?.body).toMatch(/^Claude Code stops in this terminal/);
    expect(closeQuestion({ id: "t1", kind: "terminal" }, [row({ agent: "codex" })])?.title).toBe("Close api-refactor?");
    expect(closeQuestion({ id: "t1", kind: "terminal" }, [row({ live: false })])).toBeNull();
    expect(closeQuestion({ id: "t2", kind: "terminal" }, [row({})])).toBeNull();
    expect(closeQuestion({ id: "view:library", kind: "view" }, [row({})])).toBeNull();
    expect(closeQuestion({ id: "chat:c1", kind: "chat" }, [], "working")?.title).toBe("Close this chat?");
    expect(closeQuestion({ id: "chat:c1", kind: "chat" }, [], "idle")).toBeNull();
  });
});
