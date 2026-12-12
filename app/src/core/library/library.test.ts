import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { Library } from "./library";
import { params, render } from "./params";
import { REVIEW_CHAIN, STARTERS } from "./starters";
import { entryParams } from "./entry";
import { cleanCommand } from "./text";

let dir: string;

beforeEach(() => {
  dir = tempDir();
});

describe("parameters", () => {
  it("are found once each and filled in as one line", () => {
    const text = "Run {{command:the tests}} in {{folder}} and report {{folder}}\nthen stop\t.";
    expect(params(text)).toEqual([{ name: "command", default: "the tests" }, { name: "folder", default: null }]);
    expect(render(text, { folder: "api" })).toEqual({ text: "Run the tests in api and report api then stop .", missing: [] });
    expect(render(text, {})).toEqual({ text: "Run the tests in {{folder}} and report {{folder}} then stop .", missing: ["folder"] });
    expect(render("x {{a}}", { a: "1\x1b[201~2\n3" }).text).toBe("x 1[201~2 3");          // no keys in values
  });

  it("drop what Python's isprintable() refuses", () => {
    expect(cleanCommand(" a b​c d é 🙂 ")).toBe("abcd é 🙂");
  });
});

describe("Library", () => {
  it("starts with examples and saves atomically", () => {
    const path = join(dir, "cfg", "library.json");
    const lib = new Library(path);
    expect(lib.entries).toHaveLength(STARTERS.length);
    expect(existsSync(path)).toBe(false);                                     // examples until the first change
    const { entry, error } = lib.put({ name: "Deploy", kind: "command", text: "make deploy ENV={{env:staging}}" });
    expect(error).toBe("");
    expect(JSON.parse(readFileSync(path, "utf8")).entries.at(-1).name).toBe("Deploy");
    const again = new Library(path);
    expect(again.entries.map((e) => e.name)).toEqual(lib.entries.map((e) => e.name));
    expect(again.put({ id: entry!.id, name: "Deploy", kind: "command", text: "make deploy" }).entry!.id).toBe(entry!.id);
    const other = again.put({ id: "not valid!", name: "Other", kind: "prompt", text: "x" }).entry!;   // a bad id adds, never replaces
    expect(other.id).not.toBe(entry!.id);
    expect(again.find(entry!.id)!.text).toBe("make deploy");
    expect(render("x {{a}}", null).missing).toEqual(["a"]);
    expect(again.delete(entry!.id)).toBe("");
    expect(again.find(entry!.id)).toBeUndefined();
  });

  it("rejects bad entries and survives a bad file", () => {
    const lib = new Library(null);
    expect(lib.put({ name: "", kind: "prompt", text: "x" }).error).toBe("it needs a name");
    expect(lib.put({ name: "x", kind: "shell", text: "x" }).error).toContain("kind");
    const path = join(dir, "library.json");
    writeFileSync(path, "{not json");
    const bad = new Library(path);
    expect(bad.problems).not.toEqual([]);
    expect(bad.entries).toHaveLength(STARTERS.length);
    writeFileSync(path, JSON.stringify({ entries: [{ name: "ok", kind: "prompt", text: "hi" }, { kind: "x" }, 3] }));
    const mixed = new Library(path);
    expect(mixed.entries.map((e) => e.name)).toEqual(["ok"]);
    expect(mixed.problems).toHaveLength(2);
  });

  it("reports a flawed entry in the file", () => {
    const path = join(dir, "library.json");
    writeFileSync(path, JSON.stringify({ entries: [{ name: "ok", kind: "prompt", text: "hi" }, { name: "bad", kind: "shell", text: "x" }] }));
    const lib = new Library(path);
    expect(lib.view().map((e) => e.name)).toEqual(["ok"]);
    expect(lib.problems.some((p) => p.includes("kind must be prompt or command"))).toBe(true);
  });

  it("gives entries with the same id in the file their own ids", () => {
    const path = join(dir, "library.json");
    writeFileSync(path, JSON.stringify({ entries: [{ id: "x", name: "a", kind: "prompt", text: "1" },
      { id: "x", name: "b", kind: "prompt", text: "2" }] }));
    expect(new Set(new Library(path).entries.map((e) => e.id)).size).toBe(2);
  });

  it("shows the preview that gets staged", () => {
    const lib = new Library(null);
    const entry = lib.view().find((e) => e.name === "Run the tests and fix failures")!;
    expect(entry.params).toEqual([{ name: "command", default: "the test suite" }]);
    expect(render(entry.text, { command: "pytest -q\ttests/\x1b" })).toEqual({
      text: "Run pytest -q tests/ and fix what fails. Keep the fixes small and explain each one.", missing: [] });
  });
});

describe("chain templates", () => {
  it("keep only their steps", () => {
    const path = join(dir, "library.json");
    const lib = new Library(path);
    const starter = lib.entries.find((e) => e.kind === "chain")!;
    expect(starter.steps.map((s) => s.agent)).toEqual(["codex", "claude", "codex"]);
    expect(starter.steps.map((s) => s.after)).toEqual([-1, 0, 1]);
    expect(entryParams(starter)).toEqual([{ name: "area", default: "the uncommitted changes" }]);
    const { entry: saved, error } = lib.put({ name: "Plan then build", kind: "chain", steps: [
      { agent: "codex", text: "Plan {{feature}}. Don't change any files.", approved: "x", sid: "abc" },
      { agent: "claude", text: "Build the plan attached below.", after: 7, input: "an old answer" }] });
    expect(error).toBe("");
    expect(saved!.steps).toEqual([{ agent: "codex", text: "Plan {{feature}}. Don't change any files.", after: -1 },
      { agent: "claude", text: "Build the plan attached below.", after: 0 }]);
    const again = new Library(path);                                          // survives a reload, and the others too
    expect(again.find(saved!.id)!.steps).toEqual(saved!.steps);
    expect(again.entries).toHaveLength(lib.entries.length);
    expect(again.chainSteps(saved!.id, {}).missing).toEqual(["feature"]);
    const filled = again.chainSteps(saved!.id, { feature: "CSV export" });
    expect(filled.missing).toEqual([]);
    expect(filled.steps![0].text).toBe("Plan CSV export. Don't change any files.");
    expect(lib.put({ name: "One step", kind: "chain", steps: [{ agent: "codex", text: "x" }] }).error)
      .toMatch(/^“One step”: a chain needs/);
    expect(again.chainSteps(again.entries[0].id, {}).error).toBe("No such chain.");
  });

  it("render the review chain without missing values", () => {
    const steps = REVIEW_CHAIN.map((s) => render(s.text, {}));
    expect(steps.every((s) => s.missing.length === 0)).toBe(true);
    expect(steps[0].text).toMatch(/^Review the uncommitted changes in this repository/);
  });
});
