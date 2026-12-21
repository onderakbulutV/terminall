import { describe, expect, it } from "vitest";
import { checkRows, withCheck } from "./checkRows";

describe("the checks before done in Settings", () => {
  it("lists the open projects first, then the closed ones that keep a check", () => {
    const rows = checkRows([{ root: "/code/web", name: "web" }, { root: "/code/app", name: "app" }],
      { "/code/app": "npm test", "/code/old/zeta": "make", "/code/old/alpha": "cargo test" });
    expect(rows.map((r) => [r.name, r.command, r.open])).toEqual([["web", "", true], ["app", "npm test", true],
      ["alpha", "cargo test", false], ["zeta", "make", false]]);
  });

  it("sets one project's command on one line, and removes an empty one", () => {
    expect(withCheck({ "/a": "x" }, "/b", "  npm run typecheck\n&& npm test ")).toEqual({ "/a": "x", "/b": "npm run typecheck && npm test" });
    expect(withCheck({ "/a": "x", "/b": "y" }, "/b", "  ")).toEqual({ "/a": "x" });
  });
});
