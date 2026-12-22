// The demo's GitHub: made-up pull requests for the demo's repositories, kept in memory. It never starts gh.
import type { NewPull, PullDetail, PullRow } from "@shared/github";
import type { GitHubClient } from "./gh";

const minutesAgo = (now: number, minutes: number) => new Date(now - minutes * 60_000).toISOString();

function rows(now: number): Record<string, PullDetail[]> {
  const pr = (p: Partial<PullDetail> & Pick<PullRow, "number" | "title" | "head">): PullDetail => ({
    author: "demo", base: "main", state: "open", draft: false, updated: minutesAgo(now, 30), merged: null, additions: 12,
    deletions: 3, review: "", checks: "passing", body: "", url: "", mergeable: "yes", blocked: "", files: [], checkList: [], headSha: "", ...p,
  });
  return {
    "acme/acme-api": [
      pr({ number: 42, title: "Add rate limiting to the public API", head: "rate-limit", updated: minutesAgo(now, 8), additions: 64, deletions: 2,
        review: "approved", body: "Limits each API key to 100 requests a minute.\n\n- a middleware that counts requests per key\n- a 429 answer with Retry-After\n- tests for the reset",
        files: [{ path: "src/middleware/rate_limit.py", additions: 41, deletions: 0 }, { path: "tests/test_rate_limit.py", additions: 23, deletions: 2 }],
        checkList: [{ name: "test", state: "passing" }, { name: "lint", state: "passing" }] }),
      pr({ number: 41, title: "Export orders as CSV", head: "csv-export", author: "demo-bot", checks: "pending", review: "review required",
        mergeable: "unknown", blocked: "Branch protection blocks it: a review or a check is still needed.",
        files: [{ path: "src/export.py", additions: 12, deletions: 3 }], checkList: [{ name: "test", state: "pending" }] }),
      pr({ number: 39, title: "Bump the database driver to 4.2", head: "db-4.2", state: "merged", merged: minutesAgo(now, 170),
        updated: minutesAgo(now, 170), additions: 1, deletions: 1, files: [{ path: "requirements.txt", additions: 1, deletions: 1 }] }),
    ],
    "acme/docs-site": [
      pr({ number: 17, title: "Rewrite the getting-started guide", head: "getting-started", checks: "failing", review: "changes requested",
        blocked: "Some checks are failing.", files: [{ path: "docs/getting-started.md", additions: 9, deletions: 4 }],
        checkList: [{ name: "build", state: "failing" }, { name: "links", state: "passing" }] }),
    ],
  };
}

const DIFF: Record<number, string> = {
  42: "diff --git a/src/middleware/rate_limit.py b/src/middleware/rate_limit.py\nnew file mode 100644\n--- /dev/null\n+++ b/src/middleware/rate_limit.py\n@@ -0,0 +1,3 @@\n+LIMIT_PER_MINUTE = 100\n+\n+def allow(key, counts): return counts.get(key, 0) < LIMIT_PER_MINUTE\n",
};

type PullNew = NewPull & { number: number };

/** The commit every branch pushed in the demo is at. */
export const DEMO_HEAD = "de30".padEnd(40, "0");

/** Seconds the checks of a pull request opened in the demo run before they pass. */
const DEMO_CHECKS_SECONDS = 20;

/** A pull request opened in the demo, as GitHub would list it: its checks pass a little after it was opened. */
function openedRow(p: PullNew & { at: number }, now: number): PullDetail {
  const at = new Date(Math.min(p.at, now)).toISOString();
  const passed = now - p.at >= DEMO_CHECKS_SECONDS * 1000;
  return { number: p.number, title: p.title, author: "demo", head: p.head, base: p.base, state: "open", draft: p.draft, updated: at,
    merged: null, additions: 0, deletions: 0, review: "", checks: passed ? "passing" : "pending", body: p.body, url: "",
    mergeable: passed ? "yes" : "unknown", blocked: p.draft ? "It is a draft." : "",
    files: [], checkList: [{ name: "test", state: passed ? "passing" : "pending" }], headSha: DEMO_HEAD };
}

/** A GitHub client with made-up pull requests, signed in as "demo"; merging one only marks it merged here. */
export function demoGitHub(clock: () => number = Date.now): GitHubClient {
  const merged = new Map<string, number>();                // "owner/name#number" -> when it was merged here
  const opened = new Map<string, (PullNew & { at: number })[]>();   // pull requests opened here, by repository
  const all = () => {
    const now = clock();
    const lists = rows(now);
    for (const [slug, list] of opened) {
      lists[slug] = [...list.map((p) => openedRow(p, now)), ...(lists[slug] ?? [])];
    }
    for (const [slug, list] of Object.entries(lists)) {
      for (const p of list) {
        const at = merged.get(`${slug}#${p.number}`);
        if (at !== undefined) Object.assign(p, { state: "merged", merged: new Date(at).toISOString(), updated: new Date(at).toISOString(), blocked: "" });
      }
    }
    return lists;
  };
  const find = (slug: string, number: number) => {
    const pull = (all()[slug] ?? []).find((p) => p.number === number);
    if (!pull) throw new Error("GitHub doesn't know that pull request.");
    return pull;
  };
  return {
    status: async () => ({ cli: true, account: "demo", problem: "" }),
    pulls: async (slug, state) => (all()[slug] ?? []).filter((p) => p.state === state),
    pull: async (slug, number) => find(slug, number),
    diff: async (slug, number) => {
      find(slug, number);
      return DIFF[number] ?? "diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-# Old title\n+# New title\n";
    },
    create: async (slug, pull) => {
      const list = opened.get(slug) ?? [];
      const number = 100 + list.length + 1;
      opened.set(slug, [{ ...pull, number, at: clock() }, ...list]);
      return number;
    },
    merge: async (slug, number, _method, head) => {
      const pull = find(slug, number);
      if (pull.state !== "open") throw new Error("That pull request isn't open.");
      if (pull.blocked) throw new Error(`GitHub won't merge it. ${pull.blocked}`);
      if (head && pull.headSha && head !== pull.headSha) throw new Error("Its branch moved on since it was checked.");
      merged.set(`${slug}#${number}`, clock());
    },
    ready: async (slug, number) => {
      const p = (opened.get(slug) ?? []).find((o) => o.number === number);
      if (!p) throw new Error("GitHub doesn't know that pull request.");
      p.draft = false;
    },
    rules: async () => ({ pullRequests: true, approvals: 0, methods: ["rebase", "squash", "merge"], checks: ["test"] }),
    checkRuns: async () => [],
    runLog: async () => "",
    rerun: async () => {},
    reviewThreads: async () => [],
  };
}
