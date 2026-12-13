import { describe, expect, it } from "vitest";
import { chatTitle } from "./chatTitle";

describe("a chat's name", () => {
  it("is the agent and the folder until you write, then the first line you wrote, shortened", () => {
    expect(chatTitle({ agent: "codex", cwd: "/Users/me/shop", items: [] })).toBe("Codex · shop");
    expect(chatTitle({ agent: "claude", cwd: "/x", items: [{ kind: "you", id: "1", text: "\n  Fix   the login\nand more" }] })).toBe("Fix the login");
    const long = chatTitle({ agent: "claude", cwd: "/x", items: [{ kind: "you", id: "1", text: "a".repeat(80) }] });
    expect(long).toHaveLength(48);
    expect(long.endsWith("…")).toBe(true);
  });
});
