import { describe, expect, it } from "vitest";
import { sameNotice, shapeNotice } from "./notice";

describe("a message in the corner", () => {
  it("keeps a short text as its title, starting it as a sentence", () => {
    expect(shapeNotice("success", "  Saved  ")).toEqual({ tone: "success", title: "Saved", detail: "" });
    expect(shapeNotice("error", "the disk is full", "try again")).toEqual({ tone: "error", title: "The disk is full", detail: "Try again" });
    expect(shapeNotice("info", "terminALL is up to date").title).toBe("terminALL is up to date");
  });

  it("splits a long text after its first sentence, or at a colon, into a title and one line of detail", () => {
    const long = "csv-export-for-orders doesn't run in one of terminALL's terminals. Open the session in terminALL, or send the prompt from its own window.";
    expect(shapeNotice("warning", long)).toEqual({ tone: "warning",
      title: "csv-export-for-orders doesn't run in one of terminALL's terminals.",
      detail: "Open the session in terminALL, or send the prompt from its own window." });
    expect(shapeNotice("error", `Claude Code couldn't start: ${"the folder is missing and ".repeat(4)}more`).title).toBe("Claude Code couldn't start");
  });

  it("keeps a title and a detail short, cut at a word", () => {
    const n = shapeNotice("error", "x".repeat(200), "word ".repeat(60));
    expect(n.title.length).toBeLessThanOrEqual(80);
    expect(n.detail.length).toBeLessThanOrEqual(140);
    expect(sameNotice(n, { ...n })).toBe(true);
  });
});
