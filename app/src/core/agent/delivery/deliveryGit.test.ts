import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepo, g, realTempDir } from "../../git/testRepo";
import { addedLines, deliveryGit, rawFiles } from "./deliveryGit";

/** A repository with an origin on disk (its main pushed) and an agent's branch with two commits. */
function repoWithBranch(): { root: string; origin: string } {
  const root = cleanRepo();
  const origin = join(realTempDir(), "origin.git");
  mkdirSync(origin);
  g(origin, "init", "-q", "--bare", "-b", "main");
  g(root, "remote", "add", "origin", origin);
  g(root, "push", "-q", "origin", "main");
  g(root, "remote", "set-head", "origin", "main");
  g(root, "switch", "-q", "-c", "feature/agent-x");
  writeFileSync(join(root, "c.py"), "c = 1\n");
  g(root, "add", "c.py");
  g(root, "commit", "-q", "-m", "Add c.");
  symlinkSync("c.py", join(root, "link.py"));
  g(root, "add", "link.py");
  g(root, "commit", "-q", "-m", "Add a link to c.");
  return { root, origin };
}

describe("the git of a delivery", () => {
  it("reads the base branch and the commits the branch would push, with their links", async () => {
    const { root } = repoWithBranch();
    const git = deliveryGit();
    expect(await git.base(root)).toBe("main");
    expect(await git.has(root, "feature/agent-x")).toBe(true);
    expect(await git.has(root, "feature/other")).toBe(false);
    const commits = await git.pending(root, "feature/agent-x", "main");
    expect(commits.map((c) => c.message)).toEqual(["Add c.", "Add a link to c."]);
    expect(commits[0]).toMatchObject({ added: ["c = 1"], files: ["c.py"], links: [] });
    expect(commits[1]).toMatchObject({ files: ["link.py"], links: ["link.py"] });
  });

  it("pushes the branch to origin without force", async () => {
    const { root, origin } = repoWithBranch();
    const git = deliveryGit();
    const head = await git.head(root, "feature/agent-x");
    await git.push(root, "feature/agent-x", head);
    expect(g(origin, "rev-parse", "refs/heads/feature/agent-x").trim()).toBe(head);
    g(root, "switch", "-q", "-c", "side", "main");                 // someone else pushed to the branch in between
    g(root, "commit", "-q", "--allow-empty", "-m", "Other.");
    g(root, "push", "-q", "-f", "origin", "side:feature/agent-x");
    g(root, "switch", "-q", "feature/agent-x");
    await expect(git.push(root, "feature/agent-x", head)).rejects.toThrow("The remote has commits you don't have");
  });

  it("reads a merge as what it brings onto the branch, a link in it included", async () => {
    const { root } = repoWithBranch();
    g(root, "switch", "-q", "-c", "side", "main");
    symlinkSync("a.py", join(root, "side-link.py"));
    writeFileSync(join(root, "d.py"), "d = 1\n");
    g(root, "add", "side-link.py", "d.py");
    g(root, "commit", "-q", "-m", "Side work.");
    g(root, "switch", "-q", "feature/agent-x");
    g(root, "merge", "-q", "--no-ff", "-m", "Merge the side work.", "side");
    const commits = await deliveryGit().pending(root, "feature/agent-x", "main");
    const merge = commits.find((c) => c.message === "Merge the side work.")!;
    expect(merge.links).toEqual(["side-link.py"]);
    expect(merge.added).toContain("d = 1");
  });

  it("says there is no GitHub name for an origin elsewhere", async () => {
    const { root } = repoWithBranch();
    expect(await deliveryGit().slug(root)).toBeNull();
    g(root, "remote", "set-url", "origin", "git@github.com:acme/tool.git");
    expect(await deliveryGit().slug(root)).toBe("acme/tool");
  });

  it("reads git's raw lines and a patch's added lines", () => {
    expect(rawFiles(":000000 100644 0000 1111 A\tsrc/a.ts\n:000000 120000 0000 2222 A\tnode_modules\n:100644 000000 3333 0000 D\told.ts"))
      .toEqual({ files: ["src/a.ts", "node_modules"], links: ["node_modules"] });
    expect(addedLines("+++ b/a\n@@ -0,0 +1 @@\n+x\n-y\n+z")).toEqual(["x", "z"]);
  });
});
