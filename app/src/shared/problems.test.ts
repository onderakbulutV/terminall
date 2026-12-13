import { describe, expect, it } from "vitest";
import { clipWords, problemText } from "./problems";

describe("a problem as the window says it", () => {
  it("drops what only a developer reads: the IPC wrapper, the error's type, the stack", () => {
    expect(problemText(new Error("Error invoking remote method 'chat:start': Error: the folder moved\n    at x (y.js:1:2)"))).toBe("the folder moved");
    expect(problemText(new TypeError("cannot read the file"))).toBe("cannot read the file");
    expect(problemText("TypeError: x is not a function")).toBe("x is not a function");
  });

  it("puts the system's error codes in words", () => {
    expect(problemText(Object.assign(new Error("open /a/b failed"), { code: "ENOENT" }))).toBe("The file or folder isn't there.");
    expect(problemText("spawn claude EACCES")).toBe("terminALL isn't allowed to do that.");
    expect(problemText("spawn /usr/bin/git ENOENT")).toBe("git isn't installed, or isn't on your PATH.");
  });

  it("takes a reply's error, says nothing for nothing, and stays short, cut at a word", () => {
    expect(problemText({ error: "That chat can't be continued." })).toBe("That chat can't be continued.");
    expect(problemText(undefined)).toBe("");
    const long = problemText("word ".repeat(60));
    expect(long.length).toBeLessThanOrEqual(140);
    expect(long.endsWith("word…")).toBe(true);
    expect(clipWords("short")).toBe("short");
  });
});
