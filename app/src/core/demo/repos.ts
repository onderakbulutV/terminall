// The demo's three projects as small git repositories with made-up commits dated relative to now. acme-api has
// a remote (a bare repository beside the projects) that lacks its newest commit, so that one shows unpushed, and
// work not committed yet, as docs-site has, for the Git panel.
import { execFileSync } from "node:child_process";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const PROJECTS = ["acme-api", "docs-site", "mobile-app"] as const;

interface DemoCommit {
  minutesAgo: number;
  repo: (typeof PROJECTS)[number];
  subject: string;
  claude: boolean;           // made with Claude Code: its trailer is in the message
  pushed?: boolean;          // pushed to the repository's remote
  files: Record<string, string>;
}

/** Oldest first, as they are committed. */
const COMMITS: readonly DemoCommit[] = [
  { minutesAgo: 300, repo: "docs-site", subject: "Add a page about webhooks.", claude: false,
    files: { "README.md": "# Acme docs\n", "docs/webhooks.md": "# Webhooks\n\nAcme posts an event to your URL.\n" } },
  { minutesAgo: 170, repo: "acme-api", subject: "Bump the database driver to 4.2.", claude: false, pushed: true,
    files: { "requirements.txt": "dbdriver==4.2\n", "src/app.py": "app = create_app()\n",
      "src/settings.py": "RATE_LIMIT = 100\n" } },
  { minutesAgo: 95, repo: "mobile-app", subject: "Fix the crash when the order list is empty.", claude: true,
    files: { "app/screens/OrderList.tsx": "if (orders.length === 0) return <EmptyOrders />;\n",
      "app/screens/__tests__/OrderList.test.tsx": "it(\"shows the empty state\", () => {});\n" } },
  { minutesAgo: 48, repo: "docs-site", subject: "Rewrite the getting-started guide for the new CLI.", claude: true,
    files: { "docs/getting-started.md": "# Getting started\n\nRun `acme init`.\n" } },
  { minutesAgo: 9, repo: "acme-api", subject: "Add rate limiting to the public API.", claude: true,
    files: { "src/middleware/rate_limit.py": "LIMIT_PER_MINUTE = 100\n",
      "tests/test_rate_limit.py": "def test_limit_resets_per_key(client): ...\n" } },
];

/** Changes made after the last commit, left uncommitted. */
const UNCOMMITTED: Record<string, Record<string, string>> = {
  "acme-api": {
    "src/settings.py": "RATE_LIMIT = 120\nRATE_LIMIT_WINDOW_SECONDS = 60\n",
    "src/middleware/rate_limit_keys.py": "def key_for(request):\n    return request.headers.get(\"X-Api-Key\") or request.client.host\n",
  },
  "docs-site": {
    "docs/getting-started.md": "# Getting started\n\nInstall the CLI, then run `acme init` in your project.\n",
  },
};

/** Git with none of the user's own settings, hooks or signing, as the demo's author. */
function git(cwd: string, args: string[], ts: number): void {
  const date = `${Math.trunc(ts)} +0000`;
  execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
    cwd, stdio: "ignore", env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: cwd, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "demo", GIT_AUTHOR_EMAIL: "demo@example.com", GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: "demo", GIT_COMMITTER_EMAIL: "demo@example.com", GIT_COMMITTER_DATE: date,
    },
  });
}

/** Creates the repositories in `projects` (and acme-api's remote in `remotes`). */
export function writeRepos(projects: string, remotes: string, now: number): void {
  for (const repo of PROJECTS) {
    mkdirSync(join(projects, repo), { recursive: true });
    git(join(projects, repo), ["init", "-q"], now);
  }
  const remote = join(remotes, "acme-api.git");
  mkdirSync(remote, { recursive: true });
  git(remote, ["init", "-q", "--bare"], now);
  git(join(projects, "acme-api"), ["remote", "add", "origin", remote], now);
  for (const c of COMMITS) {
    const root = join(projects, c.repo);
    const ts = now - c.minutesAgo * 60;
    for (const [name, text] of Object.entries(c.files)) {
      const path = join(root, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      utimesSync(path, ts, ts);                // edited when it was committed
    }
    const message = c.claude ? `${c.subject}\n\nCo-Authored-By: Claude <noreply@anthropic.com>` : c.subject;
    git(root, ["add", "-A"], ts);
    git(root, ["commit", "-q", "-m", message], ts);
    if (c.pushed) git(root, ["push", "-q", "-u", "origin", "main"], ts);
  }
  for (const [repo, files] of Object.entries(UNCOMMITTED)) {
    for (const [name, text] of Object.entries(files)) {
      const path = join(projects, repo, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  }
}
