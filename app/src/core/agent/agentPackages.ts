// The Claude Code and Codex this terminALL is made for: the oldest version of the user's own copy it runs, and the
// package it downloads when there is none. agentPackages.test.ts keeps them the same as package-lock.json.
import type { PackagedAgent } from "@shared/agents";

export interface AgentPackage {
  /** The CLI's own version. */
  version: string;
  url: string;
  /** The archive's checksum, as npm publishes it. */
  integrity: string;
  /** Bytes to download, and on disk once unpacked. */
  size: number;
  unpacked: number;
  /** The executable's place in the package. */
  executable: string;
}

export const AGENT_PACKAGES: Record<PackagedAgent, AgentPackage> = {
  claude: {
    version: "2.1.358",
    url: "https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/-/claude-agent-sdk-darwin-arm64-0.3.358.tgz",
    integrity: "sha512-JotRkabD+AyB/ZzADR04TVPAj03CNllYsBbtYiGaPXOHEsY2w/3PVGeeuIaTu14/FPSUwk/ZnqMleAxKaotJ7Q==",
    size: 160_566_731, unpacked: 339_743_896, executable: "claude",
  },
  codex: {
    version: "0.177.4",
    url: "https://registry.npmjs.org/@openai/codex/-/codex-0.177.4-darwin-arm64.tgz",
    integrity: "sha512-3oTLmYi96o82dAFaxdxj0k1csY1Jw4if54aIrYUB1rE5UWNPv/mLzCQW9R4HjsVkuAOn4PUltYc41IJMDBh/9Q==",
    size: 141_431_477, unpacked: 373_131_134, executable: "vendor/aarch64-apple-darwin/bin/codex",
  },
};
