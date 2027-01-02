import { describe, expect, it } from "vitest";
import { NOTES_READ, type NoteSuggestion, type ProjectNotesRow } from "@shared/projectNotes";
import { lengthLine, notesFrom, rowTip, suggestionFrom } from "./notesRows";

const s = (agent: string): NoteSuggestion => ({ id: "note-1", agent, agentName: "CSV export", section: "commands", text: "Build first." });
const row = (name: string, suggestions: NoteSuggestion[] = [], kept = false): ProjectNotesRow => ({ root: `/code/${name}`, name, label: `~/code/${name}`, kept, suggestions });

describe("Notes", () => {
  it("say what a project has", () => {
    expect([rowTip(row("shop")), rowTip(row("shop", [], true)), rowTip(row("shop", [s("a")], true)), rowTip(row("shop", [s("a"), s("b")]))])
      .toEqual(["~/code/shop\nNothing noted yet", "~/code/shop\nHas notes", "~/code/shop\nAlly suggests 1 note", "~/code/shop\nAlly suggests 2 notes"]);
    expect(suggestionFrom(s("a"))).toBe("Commands · from “CSV export”");
  });

  it("warn once they are longer than what Ally reads", () => {
    expect([lengthLine("x".repeat(NOTES_READ)), lengthLine("x".repeat(NOTES_READ + 1))])
      .toEqual(["", "Ally reads the first 6,000 characters. Shorten the notes so it reads all of them."]);
  });

  it("find an agent's own suggestions", () => {
    const rows = [row("app", [s("b")]), row("shop", [s("a"), s("a"), s("b")])];
    expect([notesFrom(rows, "a"), notesFrom(rows, "c")]).toEqual([{ root: "/code/shop", name: "shop", count: 2 }, null]);
  });
});
