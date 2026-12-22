import { describe, expect, it } from "vitest";
import type { Json } from "../json";
import type { Task } from "./protocol";
import { firstLayer, groupProblem, isShared, overlap, readStep, scopeOf, writePath, type GroupStep } from "./stepGroup";

const task = (over: Partial<Task> = {}): Task => ({ project: "shop", agent: "claude", slot: "", goal: "Do it", changes: [],
  constraints: [], acceptance: [], ...over });
const step = (id: string, writes: string[], over: Partial<Omit<GroupStep, "task">> & { slot?: string; project?: string } = {}): GroupStep => {
  const { slot = id, project = "shop", ...rest } = over;
  return { id, writes, after: [], readOnly: false, task: task({ slot, project }), ...rest };
};

describe("the files a step may write", () => {
  it("are files and folders from the project's root", () => {
    expect(["src/api", "./src/api/", "src/api/**", " README.md "].map((w) => writePath(w).path)).toEqual(["src/api", "src/api", "src/api", "README.md"]);
  });

  it("are never the whole project, a pattern, or a path that leaves it", () => {
    const why = (w: unknown) => writePath(w).problem;
    for (const all of [".", "./", "**", "*"]) expect(why(all)).toContain("whole project");
    for (const out of ["/etc/hosts", "~/notes", "src\\api"]) expect(why(out)).toContain("isn't a path from the project's root");
    for (const odd of ["../other", "src/../..", "src//api", "a\u0000b"]) expect(why(odd)).toContain("isn't a plain path");
    for (const pattern of ["src/*.ts", "src/**/api", "src/{a,b}"]) expect(why(pattern)).toContain("a pattern");
    expect(why(".git/hooks")).toContain("git's own folder");
    expect(why("")).toBe("an empty path");
    expect(why(3)).toBe("an empty path");
  });

  it("overlap when one is the other or inside it, whatever the case, and not when they only start alike", () => {
    expect(overlap(["src/api"], ["src/api/client.ts"])).toBe("src/api/client.ts");
    expect(overlap(["src/API/client.ts"], ["src/api"])).toBe("src/API/client.ts");
    expect(overlap(["src/caf\u00e9"], ["src/cafe\u0301"])).not.toBe("");
    expect(overlap(["src/api"], ["src/api-docs", "src/ap"])).toBe("");
  });

  it("are shared when they declare or lock dependencies, migrate a database or are generated", () => {
    for (const p of ["package.json", "apps/web/Package.json", "Cargo.lock", "requirements-dev.txt", "db/migrations/001.sql", "src/__generated__/api.ts"]) {
      expect(isShared(p)).toBe(true);
    }
    for (const p of ["src/package.ts", "docs/requirements.md", "src/generator/a.ts"]) expect(isShared(p)).toBe(false);
  });
});

describe("a step as the supervisor wrote it", () => {
  const raw = (over: Json = {}): Json => ({ id: "api", writes: ["src/api/", "SRC/api"], after: ["base", "base", 4], read_only: false, ...over });

  it("is read with its files and order, each once", () => {
    expect(readStep(raw(), task()).step).toMatchObject({ id: "api", writes: ["src/api"], after: ["base"], readOnly: false });
  });

  it("is refused with an odd id or path, too many files, or files for a read-only step", () => {
    const why = (over: Json) => readStep(raw(over), task()).problem;
    for (const id of ["", "a b", "../x", "-x", "x".repeat(41), 7]) expect(why({ id })).toContain("A step's id");
    expect(why({ writes: ["../x"] })).toBe("Step api may write “../x”, which isn't a plain path.");
    expect(why({ writes: Array.from({ length: 21 }, (_, i) => `f${i}`) })).toContain("more than 20 files");
    expect(why({ writes: Array.from({ length: 9 }, (_, i) => `${"long".repeat(12)}/${i}`) })).toContain("too many files to list");
    expect(why({ read_only: true })).toContain("read-only but names files");
    expect(readStep(raw({ read_only: true, writes: [] }), task()).problem).toBe("");
  });
});

describe("steps that run side by side", () => {
  it("are fine when their files are apart, with read-only steps beside them", () => {
    expect(groupProblem([step("api", ["src/api"]), step("ui", ["src/ui"]), step("review", [], { readOnly: true })])).toBe("");
  });

  it("never write the same files, unless one waits for the other", () => {
    const [a, b] = [step("api", ["src/api"]), step("ui", ["src/ui", "src/api/client.ts"])];
    expect(groupProblem([a, b])).toContain("api and ui would both write src/api/client.ts");
    expect(groupProblem([a, { ...b, after: ["api"] }])).toBe("");
    // through another step too
    expect(groupProblem([a, step("mid", ["docs"], { after: ["api"] }), { ...b, after: ["mid"] }])).toBe("");
  });

  it("name their files, and leave what the project shares to a step that runs alone", () => {
    expect(groupProblem([step("api", []), step("ui", ["src/ui"])])).toContain("api runs beside another step but doesn't name");
    expect(groupProblem([step("deps", ["package.json"]), step("ui", ["src/ui"])])).toContain("package.json, which the whole project shares");
    expect(groupProblem([step("deps", ["package.json"]), step("ui", ["src/ui"], { after: ["deps"] })])).toBe("");
    expect(groupProblem([step("only", [])])).toBe("");
  });

  it("are at most two that change files, each of its own sub-agent, in one project", () => {
    const three = [step("a", ["a"]), step("b", ["b"]), step("c", ["c"])];
    expect(groupProblem(three)).toContain("Only 2 steps may change files at the same time");
    expect(groupProblem([three[0], three[1], { ...three[2], after: ["a"] }])).toBe("");
    expect(groupProblem([step("a", ["a"], { slot: "dev" }), step("b", ["b"], { slot: "dev" })])).toContain("both go to dev");
    expect(groupProblem([step("a", ["a"], { slot: "" }), step("b", ["b"], { slot: "" })])).toBe("");     // an agent without sub-agents
    expect(groupProblem([step("a", ["a"]), step("b", ["b"], { project: "site" })])).toContain("different projects");
  });

  it("wait only for steps that are there, and never for each other", () => {
    expect(groupProblem([step("a", ["a"], { after: ["z"] })])).toContain("waits for “z”");
    expect(groupProblem([step("a", ["a"], { after: ["a"] })])).toBe("Steps a wait for each other.");
    expect(groupProblem([step("a", ["a"], { after: ["b"] }), step("b", ["b"], { after: ["a"] }), step("c", ["c"])])).toBe("Steps a, b wait for each other.");
    expect(groupProblem([step("a", ["a"]), step("a", ["b"])])).toBe("Two steps have the id a.");
    expect(groupProblem(Array.from({ length: 7 }, (_, i) => step(`s${i}`, [], { readOnly: true })))).toContain("6 is the most");
  });

  it("start with those that wait for none", () => {
    const { now, later } = firstLayer([step("base", ["src/types.ts"]), step("api", ["src/api"], { after: ["base"] }), step("docs", ["docs"])]);
    expect([now.map((s) => s.id), later.map((s) => s.id)]).toEqual([["base", "docs"], ["api"]]);
  });
});

describe("what a step changed", () => {
  const changes = (files: Json[], over: Json = {}): Json => ({ state: "complete", files, commits: [], moreFiles: 0, partial: false,
    ambiguous: "", startHead: "a1", endHead: "a1", ...over });
  const file = (path: string, over: Json = {}): Json => ({ path, status: "modified", old: null, committed: false, uncommitted: true, ...over });

  it("is inside its files, or listed when it isn't", () => {
    expect(scopeOf(changes([file("src/api/a.ts"), file("src/API/b.ts")]), ["src/api"])).toEqual({ outside: [], unknown: "" });
    expect(scopeOf(changes([file("src/api/a.ts"), file("src/ui/b.ts"), file("src/api-docs.md")]), ["src/api"]).outside).toEqual(["src/api-docs.md", "src/ui/b.ts"]);
    expect(scopeOf(changes([]), ["src/api"])).toEqual({ outside: [], unknown: "" });
  });

  it("counts where a renamed file was, not where a copied one came from", () => {
    expect(scopeOf(changes([file("src/api/a.ts", { status: "renamed", old: "src/ui/a.ts" })]), ["src/api"]).outside).toEqual(["src/ui/a.ts"]);
    expect(scopeOf(changes([file("src/api/a.ts", { status: "copied", old: "src/ui/a.ts" })]), ["src/api"]).outside).toEqual([]);
  });

  it("never holds a file the project shares, also inside its own folder", () => {
    expect(scopeOf(changes([file("app/package-lock.json")]), ["app"]).outside).toEqual(["app/package-lock.json"]);
  });

  it("can't be told from a summary that is missing, cut or unclear", () => {
    expect(scopeOf({}, ["a"]).unknown).toBe("What it changed wasn't recorded.");
    expect(scopeOf({ state: "unavailable", reason: "git couldn't read the worktree when the run ended." }, ["a"]).unknown).toContain("couldn't read");
    expect(scopeOf(changes([], { partial: true }), ["a"]).unknown).toContain("more files than");
    expect(scopeOf(changes([], { moreFiles: 3 }), ["a"]).unknown).toContain("more files than");
    expect(scopeOf(changes([], { ambiguous: "The branch changed during the run." }), ["a"]).unknown).toContain("branch changed");
    expect(scopeOf(changes([file("a")], { endHead: "b2" }), ["a"]).unknown).toContain("commits");
    expect(scopeOf(changes([file("a", { committed: true })], { endHead: "b2" }), ["a"])).toEqual({ outside: [], unknown: "" });
  });
});
