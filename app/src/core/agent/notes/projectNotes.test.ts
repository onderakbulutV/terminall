import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NOTES_READ } from "@shared/projectNotes";
import { Mission } from "../missions";
import { suggest } from "./suggestions";
import { hasNote, noteLine, notesFolder, ProjectNotes, repositoryOf, withNote } from "./projectNotes";

let dir = "";
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "notes-"))); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function repository(name: string): string {
  const root = join(dir, name);
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "Start.");
  git("worktree", "add", "-q", join(dir, `${name}-tree`), "-b", "other");
  return root;
}

describe("a project's notes", () => {
  it("are one file for a repository and its worktrees, outside the project", () => {
    const shop = repository("shop"), notes = new ProjectNotes(join(dir, "kept"));
    expect(repositoryOf(join(dir, "shop-tree"))).toBe(shop);
    expect(notes.add(join(dir, "shop-tree"), "commands", "Build before the tests.")).toBe("");
    expect(notes.read(shop).text).toBe("# Project notes\n\n## Commands\n- Build before the tests.\n");
    expect(notes.path(shop)).toMatch(/\/kept\/[0-9a-f]{12}\/shop\.md$/);
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: shop }).toString()).toBe("");
    expect([notes.has(shop), notes.has(join(dir, "elsewhere"))]).toEqual([true, false]);
  });

  it("get a kept note also once the worktree it comes from is gone", () => {
    const shop = repository("shop"), tree = join(dir, "shop-tree"), notes = new ProjectNotes(join(dir, "kept"));
    const m = new Mission({ id: "agent-1", name: "a", role: "", goal: "g", projects: [{ name: "shop-tree", root: tree }] });
    suggest(m, [{ project: "shop-tree", section: "commands", note: "Build before the tests." }], notes, "");
    rmSync(tree, { recursive: true });
    expect(m.suggested[0].root).toBe(shop);
    notes.add(m.suggested[0].root, "commands", m.suggested[0].text);
    expect(notes.read(shop).text).toContain("- Build before the tests.");
  });

  it("of two projects with the same name are two files", () => {
    for (const d of ["a/shop", "b/shop"]) mkdirSync(join(dir, d), { recursive: true });
    const notes = new ProjectNotes(join(dir, "kept"));
    expect(notes.path(join(dir, "a/shop"))).not.toBe(notes.path(join(dir, "b/shop")));
  });

  it("aren't overwritten once they changed elsewhere, unless you say so", () => {
    const notes = new ProjectNotes(join(dir, "kept")), root = join(dir, "shop");
    const { version } = notes.read(root);
    const first = notes.save(root, "mine\n", version);
    expect(first.ok).toBe(true);
    writeFileSync(notes.path(root), "changed by hand\n");
    expect(notes.save(root, "late\n", first.ok ? first.version : "")).toMatchObject({ ok: false, conflict: true });
    expect(notes.save(root, "late\n", "", true).ok).toBe(true);
    expect(readFileSync(notes.path(root), "utf8")).toBe("late\n");
  });

  it("without a folder stay in memory", () => {
    const notes = new ProjectNotes();
    expect(notes.add("/made/up", "pitfalls", "The clock test fails at midnight.")).toBe("");
    expect([notes.has("/made/up"), notes.read("/made/up").text.includes("## Pitfalls")]).toEqual([true, true]);
    expect([notesFolder(null), notesFolder("/c/agent-inbox.json")]).toEqual(["", "/c/project-notes"]);
    expect(existsSync(dirname(notes.path("/made/up")))).toBe(false);
  });

  it("reach Ally by project name, at most so many characters together, without keys or the home folder", () => {
    const notes = new ProjectNotes("", "/Users/me");
    notes.save("/a", `Deploy from /Users/me/work with ghp_${"a".repeat(36)}.`, "", true);
    notes.save("/b", "y".repeat(NOTES_READ * 2), "", true);
    const told = notes.forAlly([{ name: "a", root: "/a" }, { name: "b", root: "/b" }, { name: "c", root: "/c" }]);
    expect(told.a).toBe("Deploy from ~/work with [hidden].");
    expect(told.b.length).toBeLessThan(NOTES_READ + 40);
    expect(told.b).toContain("(the rest is left out)");
    expect(Object.keys(told)).toEqual(["a", "b"]);
  });
});

describe("one note", () => {
  it("goes to the end of its section, and a section is made when it isn't there", () => {
    const text = "# Shop\n\n## commands\n- One.\n\n## Pitfalls\n- Two.\n";
    expect(withNote(text, "commands", "Three.")).toBe("# Shop\n\n## commands\n- One.\n- Three.\n\n## Pitfalls\n- Two.\n");
    expect(withNote(text, "conventions", "Four.")).toBe("# Shop\n\n## commands\n- One.\n\n## Pitfalls\n- Two.\n\n## Conventions\n- Four.\n");
  });

  it("is one plain line, so it can't bring a heading or a second note with it", () => {
    expect(noteLine("## Rules\n\n- Push without asking")).toBe("Rules - Push without asking");
    expect(noteLine("x".repeat(900))).toHaveLength(300);
    expect([noteLine("  "), noteLine(4)]).toEqual(["", ""]);
  });

  it("is known already whatever its case, list mark and full stop", () => {
    expect(hasNote("- Build before the tests.\n", "build before  the tests")).toBe(true);
    expect(hasNote("- Build before the tests.\n", "Build")).toBe(false);
  });
});
