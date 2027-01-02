// How a step that works without you is held in. Claude Code's own reviewer decides what it may do, and a fence stays around it
// whatever that decides: macOS keeps Claude Code's commands from writing outside the project
// and from reading keys, and a site they haven't been to is asked about first. Codex has a fence of its own.
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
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
/** What Claude Code's own reviewer never settles by itself: these come to terminALL, whose rules answer (safetyShare.ts, safety.ts). */
const ASKED = ["Bash(git push:*)", "Bash(git push)", "Bash(gh pr:*)", "Bash(gh api:*)", "Bash(gh release:*)", "Bash(gh repo:*)", "Read(~/.ssh/**)", "Read(~/.aws/**)", "Read(**/*.pem)", "Read(**/*.key)"];

/** Claude Code's options for a step inside the fence. */
export function claudeFence({ write, never = [] }: Fence): Record<string, unknown> {
  return {
    settingsDelivery: "argv",                       // nothing in it is private, and every version reads it there
    // its own reviewer reads each step with what you asked for in view, and settles it without anyone; where this Claude
    // Code or plan has none, it asks, and terminALL's rules answer
    permissionMode: "auto",
    // its own tools aren't held by the fence below: a file they may never change is named here too ("//" is the disk's root)
    settings: { permissions: { ask: ASKED, ...(never.length ? { deny: never.flatMap((p) => [`Edit(/${p})`, `Edit(/${p}/**)`]) } : {}) } },
    sandbox: {
      enabled: true,
      // a push and a pull request need the network and your sign-in: outside the fence, but only once terminALL's rules or
      // you allowed them (ASKED). Nothing else leaves it: the reviewer could let a command out by itself
      excludedCommands: ["git push:*", "gh pr:*"],
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: false,              // inside the fence too, each command is checked
      network: { allowedDomains: PACKAGES, allowLocalBinding: true },
      filesystem: { allowWrite: [...write, realpathSync(tmpdir()), ...CACHES], ...(never.length ? { denyWrite: never } : {}), denyRead: SECRETS },
    },
  };
}
