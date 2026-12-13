import { describe, expect, it } from "vitest";
import type { ChangesView } from "@shared/changes";
import { changesHelp, countsText, fileIds, repoState, stepFile } from "./changesLogic";

const file = (id: string) => ({ id, badge: "M", name: id, committed: false, adds: "1", dels: "0", by: "" });
const view: ChangesView = { title: "", all: false, empty: "", repos: [
  { name: "api", uncommitted: 2, committed: 1, folders: [{ name: "./", files: [file("1:0"), file("1:1")] }, { name: "src/", files: [file("1:2")] }] },
  { name: null, uncommitted: 0, committed: 0, folders: [{ name: "~/notes/", files: [file("1:3")] }] },
] };

describe("the git changes view", () => {
  it("steps through the files in the order they are listed", () => {
    const ids = fileIds(view);
    expect(ids).toEqual(["1:0", "1:1", "1:2", "1:3"]);
    expect(stepFile(ids, null, 1)).toBe("1:0");
    expect(stepFile(ids, "1:1", 1)).toBe("1:2");
    expect(stepFile(ids, "1:3", 1)).toBe("1:3");
    expect(stepFile(ids, "1:0", -1)).toBe("1:0");
    expect(stepFile([], null, 1)).toBeNull();
  });

  it("words the counts, the repositories and the keys", () => {
    expect(countsText("3", "1")).toBe("+3 −1");
    expect(countsText("-", "-")).toBeNull();
    expect(countsText(null, null)).toBeNull();
    expect(repoState(view.repos[0])).toEqual({ text: "2 uncommitted", dirty: true, committed: " · 1 committed edits" });
    expect(repoState({ ...view.repos[0], uncommitted: 0, committed: 0 })).toEqual({ text: "clean", dirty: false, committed: "" });
    expect(changesHelp(false, false)).toBe("↑/↓ file · Enter/y: full width · t: all repos · Esc/d: close");
    expect(changesHelp(false, true)).toBe("↑/↓ file · Enter/y: full width · t: selected only · Esc/d: close");
    expect(changesHelp(true, false)).toBe("↑/↓ scroll · Enter/y/Esc: back to the list");
  });
});
