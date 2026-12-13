import { describe, expect, it } from "vitest";
import type { RepoCommit } from "../git/commits";
import { GitRoots } from "../git/root";
import { recentEdits } from "../git/sessionRepos";
import { fakeSession } from "../git/testSessions";
import { HOME } from "../testing/fixtures";
import { commitRow, editFolder, filesPanel } from "./panels";
import { DISK_RESCAN, GIT_RESCAN, RecentWork } from "./recentWork";

const now = 1_800_000_000;
const api = fakeSession({ sid: "a", name: "api", cwd: `${HOME}/api`, edits: [[now - 10, `${HOME}/api/app.py`], [now - 30, `${HOME}/api/src/lib/deep/x/y.py`, "Write"]] });
const web = fakeSession({ sid: "w", name: "web", cwd: `${HOME}/web`, edits: [[now - 20, `${HOME}/web/index.html`]] });

describe("the Recently edited files panel", () => {
  it("writes a file's folder from its session's folder", () => {
    expect(editFolder(`${HOME}/api/app.py`, `${HOME}/api/`, HOME)).toBe(".");
    expect(editFolder(`${HOME}/api/src/app.py`, `${HOME}/api`, HOME)).toBe("src");
    expect(editFolder(`${HOME}/api/a/b/c/d/app.py`, `${HOME}/api`, HOME)).toBe("…/b/c/d");
    expect(editFolder(`${HOME}/other/app.py`, `${HOME}/api`, HOME)).toBe("~/other");
  });

  it("lists every session's edits, newest first", () => {
    const panel = filesPanel(recentEdits([api, web]), true, null, HOME);
    expect(panel.title).toBe("Recently edited files · all");
    expect(panel.rows.map((r) => [r.name, r.session, r.tool, r.folder])).toEqual([
      ["app.py", "api", "Edit", "."], ["index.html", "web", "Edit", "."], ["y.py", "api", "Write", "…/lib/deep/x"]]);
    expect(panel.empty).toBe("");
  });

  it("lists only the selected session's, and says when there are none", () => {
    const edits = recentEdits([api, web]);
    const only = filesPanel(edits, false, { sid: "w", name: "web" }, HOME);
    expect(only.title).toBe("Recently edited files · only web");
    expect(only.rows.map((r) => r.name)).toEqual(["index.html"]);
    expect(filesPanel(edits, false, null, HOME)).toMatchObject({ title: "Recently edited files · only selected", rows: [],
      empty: "this session hasn't edited any files yet" });
    expect(filesPanel([], true, null, HOME).empty).toBe("no files edited in the last 24 hours");
  });
});

describe("the slower rescans", () => {
  it("scans the live sessions' folders and reads the commits only when they are due", () => {
    const scans: string[] = [];
    const since: number[] = [];
    const commit = { hash: "abc1234", ts: now - 60, author: "T", subject: "Fix", claude: true, tags: ["v1"], unpushed: true,
      repo: "api", root: `${HOME}/api`, owner: "api" } satisfies RepoCommit;
    let reads = 0;
    const work = new RecentWork(new GitRoots(HOME), () => 24, {
      scan: (root, from) => {
        scans.push(root);
        since.push(from);
        return new Map([[`${root}/notes.md`, now - 5]]);
      },
      commits: () => {
        reads += 1;
        return [commit];
      },
    });
    work.refresh([api, web], now);
    expect(scans.sort()).toEqual([`${HOME}/api`, `${HOME}/web`]);
    expect(reads).toBe(1);
    expect(since).toEqual([now - 24 * 3600, now - 24 * 3600]);
    work.refresh([api, web], now + Math.min(DISK_RESCAN, GIT_RESCAN) - 1);
    expect([scans.length, reads]).toEqual([2, 1]);
    work.refresh([api, web], now + GIT_RESCAN + 1);
    expect([scans.length, reads]).toEqual([4, 2]);
    expect(work.edits([api, web], 10).map((e) => [e.path, e.tool])).toContainEqual([`${HOME}/web/notes.md`, "disk"]);
    expect(work.commits.map(commitRow)).toEqual([{ hash: "abc1234", ts: now - 60, repo: "api", subject: "Fix", claude: true,
      tags: ["v1"], unpushed: true, owner: "api" }]);
  });
});
