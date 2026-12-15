import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { GitRoots } from "./root";
import { ownerOf, owners, recentEdits, repoCandidates } from "./sessionRepos";
import { cleanRepo, g, realTempDir } from "./testRepo";
import { fakeSession } from "./testSessions";

const now = 1_800_000_000;

describe("repoCandidates", () => {
  it("finds the repositories of live sessions' folders, the ones inside them and the folders they touched", () => {
    const home = realTempDir();
    const work = join(home, "work");
    mkdirSync(work);
    const inner = join(work, "inner");
    mkdirSync(inner);
    g(inner, "init", "-q");
    const touched = cleanRepo();
    const old = cleanRepo();
    const closed = cleanRepo();
    const roots = new GitRoots(dirname(dirname(touched)));
    const homeRoots = new GitRoots(home);
    const sessions = [
      fakeSession({ sid: "a", name: "api", cwd: work, dirs: [[join(touched, "src"), now - 60], [old, now - 49 * 3600]] }),
      fakeSession({ sid: "b", live: false, dirs: [[closed, now]] }),
    ];
    expect(repoCandidates(sessions, homeRoots, now)).toEqual(new Map([[inner, ""]]));
    expect(repoCandidates(sessions, roots, now)).toEqual(new Map([[inner, ""], [touched, "api"]]));
  });

  it("credits a repository to the session that touched it last", () => {
    const repo = cleanRepo();
    const roots = new GitRoots(dirname(dirname(repo)));
    const sessions = [
      fakeSession({ sid: "a", name: "first", dirs: [[repo, now - 100]] }),
      fakeSession({ sid: "b", name: "second", dirs: [[repo, now - 10]] }),
    ];
    expect(repoCandidates(sessions, roots, now)).toEqual(new Map([[repo, "second"]]));
  });
});

describe("recentEdits", () => {
  it("keeps each file's newest tool edit, newest first, without scratch files", () => {
    const a = fakeSession({ sid: "a", edits: [[now - 30, "/w/x.py"], [now - 10, "/w/y.py", "Write"], [now, "/tmp/claude-1/s.txt"]] });
    const b = fakeSession({ sid: "b", live: false, edits: [[now - 20, "/w/x.py", "MultiEdit"]] });
    const rows = recentEdits([a, b]);
    expect(rows.map((r) => [r.path, r.tool, r.session.sid])).toEqual([["/w/y.py", "Write", "a"], ["/w/x.py", "MultiEdit", "b"]]);
    expect(recentEdits([a, b], { includeClosed: false }).map((r) => r.path)).toEqual(["/w/y.py", "/w/x.py"]);
    expect(recentEdits([a, b], { limit: 1 })).toHaveLength(1);
  });

  it("credits changes found on disk to the live session working there", () => {
    const a = fakeSession({ sid: "a", cwd: "/w", edits: [[now - 100, "/w/x.py"], [now - 2, "/w/y.py"]] });
    const other = fakeSession({ sid: "o", cwd: "/elsewhere" });
    const disk = new Map([["/w/x.py", now - 50], ["/w/y.py", now], ["/w/z.py", now - 1], ["/nobody/q.py", now]]);
    const rows = recentEdits([a, other], { disk });
    expect(rows.map((r) => [r.path, r.tool, r.ts])).toEqual([
      ["/w/z.py", "disk", now - 1],
      ["/w/y.py", "Edit", now - 2],       // the tool edit explains the disk change
      ["/w/x.py", "disk", now - 50],      // changed again after the tool edit
    ]);
  });

  it("lets a tool edit explain a disk change up to five seconds after it", () => {
    const a = fakeSession({ sid: "a", cwd: "/w", edits: [[now - 10, "/w/x.py"]] });
    const close = recentEdits([a], { disk: new Map([["/w/x.py", now - 5]]) });
    expect(close.map((r) => [r.tool, r.ts])).toEqual([["Edit", now - 10]]);
    const later = recentEdits([a], { disk: new Map([["/w/x.py", now - 4]]) });
    expect(later.map((r) => [r.tool, r.ts])).toEqual([["disk", now - 4]]);
  });
});

describe("ownerOf", () => {
  it("prefers the session that touched the most specific folder, then the latest, then the one whose folder holds it", () => {
    const a = fakeSession({ sid: "a", cwd: "/w", dirs: [["/w/pkg", now - 10]] });
    const b = fakeSession({ sid: "b", cwd: "/w/pkg", dirs: [["/w/pkg/deep", now - 50]] });
    const c = fakeSession({ sid: "c", cwd: "/w2", dirs: [["/w/pkg", now - 5]] });
    const live = [b, a, c];
    expect(ownerOf("/w/pkg/deep/f.py", live)?.sid).toBe("b");
    expect(ownerOf("/w/pkg/f.py", live)?.sid).toBe("c");
    expect(ownerOf("/w/top.py", live)?.sid).toBe("a");
    expect(ownerOf("/w2/f.py", live)?.sid).toBe("c");
    expect(ownerOf("/nowhere/f.py", live)).toBeNull();
  });

  it("finds the same owner as comparing every file with every folder", () => {
    const brute = (path: string, live: ReturnType<typeof fakeSession>[]) => {
      let best: (typeof live)[number] | null = null, bestLen = -1, bestTs = 0;
      for (const s of live) for (const tr of s.transcripts) for (const [dir, ts] of tr.dirs) {
        if (path.startsWith(dir + "/") && (dir.length > bestLen || (dir.length === bestLen && ts > bestTs))) [best, bestLen, bestTs] = [s, dir.length, ts];
      }
      return best ?? live.find((s) => path.startsWith(s.cwd.replace(/\/+$/, "") + "/")) ?? null;
    };
    let seed = 7;
    const pick = <T>(xs: T[]) => xs[(seed = (seed * 1103515245 + 12345) % 2147483648) % xs.length];
    const folders = ["/w", "/w/a", "/w/a/b", "/w/a/b/c", "/w/d", "/x", "/x/y", "/w/a/"];
    const live = Array.from({ length: 6 }, (_, i) => fakeSession({ sid: `s${i}`, cwd: pick(folders),
      dirs: Array.from({ length: 5 }, () => [pick(folders), now - pick([1, 2, 3, 4])] as [string, number]) }))
      .sort((a, b) => b.cwd.length - a.cwd.length);
    const find = owners(live);
    for (let i = 0; i < 300; i++) {
      const path = `${pick(folders).replace(/\/$/, "")}/${pick(["f.py", "g/h.ts", "c/d/e.md"])}`;
      expect(find(path)?.sid ?? null).toBe(brute(path, live)?.sid ?? null);
    }
  });
});
