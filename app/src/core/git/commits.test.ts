import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { CommitCache, commitsBetween, recentCommits } from "./commits";
import { cleanRepo, g, realTempDir } from "./testRepo";

function commit(root: string, file: string, message: string[]): void {
  writeFileSync(join(root, file), file + "\n");
  g(root, "add", "-A");
  g(root, "commit", "-q", ...message.flatMap((m) => ["-m", m]));
}

describe("recent commits", () => {
  it("lists commits of every repository newest first, with tags, owner and Claude's trailer", () => {
    const one = cleanRepo(), two = cleanRepo();
    commit(one, "x.py", ["Add x", "Co-Authored-By: Claude <noreply@example.com>"]);
    g(one, "tag", "v1");
    commit(two, "y.py", ["Add y"]);
    const out = recentCommits(new Map([[one, "api"], [two, ""]]));
    expect(out).toHaveLength(4);
    const x = out.find((c) => c.subject === "Add x")!;
    expect(x).toMatchObject({ author: "Test", tags: ["v1"], claude: true, unpushed: false, repo: basename(one), root: one, owner: "api" });
    expect(x.hash).toHaveLength(40);
    expect(out.find((c) => c.subject === "Add y")!.claude).toBe(false);
    expect(out.map((c) => c.ts)).toEqual([...out.map((c) => c.ts)].sort((a, b) => b - a));
    expect(recentCommits(new Map([[one, "api"]]), { limit: 1 })).toHaveLength(1);
  });

  it("marks commits no remote has", () => {
    const remote = cleanRepo();
    const local = join(realTempDir(), "clone");
    g(remote, "clone", "-q", remote, local);
    commit(local, "z.py", ["Local only"]);
    const out = recentCommits(new Map([[local, ""]]));
    expect(out.find((c) => c.subject === "Local only")!.unpushed).toBe(true);
    expect(out.find((c) => c.subject === "init")!.unpushed).toBe(false);
  });

  it("reads a repository again only when its branches, remotes or tags moved, or after a while", () => {
    const root = cleanRepo();
    let now = 0;
    const cache = new CommitCache(() => now);
    const subjects = () => recentCommits(new Map([[root, ""]]), {}, cache).map((c) => c.subject);
    expect(subjects()).toEqual(["init"]);
    writeFileSync(join(root, "loose.txt"), "not committed\n");
    expect(subjects()).toEqual(["init"]);                       // nothing moved: the same commits, not read again
    commit(root, "a.py", ["Add a"]);
    expect(subjects()).toEqual(["Add a", "init"]);              // a new commit moved the branch
    g(root, "commit", "-q", "--amend", "-m", "Add a, amended");
    expect(subjects()).toEqual(["Add a, amended", "init"]);
    g(root, "tag", "v2");
    expect(recentCommits(new Map([[root, ""]]), {}, cache)[0].tags).toEqual(["v2"]);
    now += 6 * 60 * 1000;                                      // read again after a while, whatever happened
    expect(subjects()).toEqual(["Add a, amended", "init"]);
  });

  it("skips folders that aren't repositories", () => {
    expect(recentCommits(new Map([[realTempDir(), ""]]))).toEqual([]);
  });
});

describe("commits between two times", () => {
  it("lists local commits in the span, oldest first", () => {
    const root = cleanRepo();
    commit(root, "x.py", ["second", "Generated with [Claude Code](https://example.com)"]);
    const now = Date.now() / 1000;
    const out = commitsBetween(root, now - 3600, now + 60);
    expect(out.map((c) => c.subject)).toEqual(["init", "second"]);
    expect(out[1].claude).toBe(true);
    expect(commitsBetween(root, now - 7200, now - 3600)).toEqual([]);
  });
});
