// The fence around a step that works without you: macOS keeps Claude Code's commands from writing outside the project
// and from reading keys, and a site they haven't been to is asked about first. Codex has a fence of its own.
import type { Fence } from "@shared/agentHost";

/** Where packages and what they download come from: reached without asking, so installing them goes on by itself. */
const PACKAGES = ["registry.npmjs.org", "registry.yarnpkg.com", "pypi.org", "files.pythonhosted.org", "crates.io", "index.crates.io", "static.crates.io",
  "proxy.golang.org", "sum.golang.org", "rubygems.org", "index.rubygems.org", "repo.maven.apache.org", "repo1.maven.org", "plugins.gradle.org", "services.gradle.org",
  "github.com", "codeload.github.com", "raw.githubusercontent.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com", "nodejs.org", "cdn.playwright.dev"];
/** What installing them writes in the home folder. */
const CACHES = ["~/.npm", "~/.cache", "~/Library/Caches", "~/Library/pnpm", "~/.pnpm-store", "~/.yarn", "~/.cargo/registry", "~/.cargo/git",
  "~/go/pkg", "~/.gradle/caches", "~/.m2/repository"];
/** Not terminALL's own folder: steps side by side work in worktrees kept there. */
const SECRETS = ["~/.aws", "~/.gnupg", "~/.kube", "~/.azure", "~/.netrc", "~/.git-credentials", "~/.docker/config.json", "~/.config/gcloud",
  "~/.config/gh", "~/Library/Keychains"];
/** Asked about whatever a project's own settings allow, so that the safety check sees them. */
const ASKED = ["Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "Read(**/.env)", "Read(**/.env.*)", "Read(~/.ssh/**)", "Read(~/.aws/**)", "Read(**/*.pem)", "Read(**/*.key)"];

/** Claude Code's options for a step inside the fence. */
export function claudeFence({ write, github = "ask" }: Fence): Record<string, unknown> {
  return {
    settingsDelivery: "argv",                       // nothing in it is private, and every version reads it there
    settings: { permissions: { ask: ASKED } },
    sandbox: {
      enabled: true,
      // still asked, and read word by word (safetyShare.ts); one joined with anything else stays inside
      ...(github === "ask" ? {} : { excludedCommands: ["git push:*", ...["create", "view", "checks", "status", "list", "diff", ...(github === "merge" ? ["merge"] : [])].map((c) => `gh pr ${c}:*`)] }),
      autoAllowBashIfSandboxed: false,              // inside the fence too, each command is checked
      network: { allowedDomains: PACKAGES, allowLocalBinding: true },
      filesystem: { allowWrite: [...write, ...CACHES], denyRead: SECRETS },
    },
  };
}
