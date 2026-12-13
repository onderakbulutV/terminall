import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import { compareChoices, compareLabel, comparePair } from "./compareLogic";

const row = (sid: string, name: string, agent: "claude" | "codex" = "claude") => ({ sid, name, agent }) as SessionRow;
const rows = [row("s1", "api-refactor"), row("codex:9", "csv-export", "codex"), row("s3", "docs-site")];

describe("the compare view", () => {
  it("opens on the selected row and the first other one", () => {
    expect(comparePair(rows, "s3")).toEqual({ left: "s3", right: "s1" });
    expect(comparePair(rows, "s1")).toEqual({ left: "s1", right: "codex:9" });
    expect(comparePair(rows, null)).toEqual({ left: "s1", right: "codex:9" });
    expect(comparePair([rows[0]], "s1")).toEqual({ left: "s1", right: "s1" });
    expect(comparePair([], null)).toBeNull();
  });

  it("names each session with its agent, and keeps one no longer listed", () => {
    expect(compareLabel(rows[1])).toBe("csv-export · Codex");
    expect(compareChoices(rows.slice(0, 1), ["s1", "gone"])).toEqual([
      { sid: "s1", label: "api-refactor · Claude" }, { sid: "gone", label: "a session no longer listed" }]);
  });
});
