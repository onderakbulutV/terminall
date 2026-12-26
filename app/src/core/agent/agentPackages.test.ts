import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { versionIn } from "@shared/versions";
import { AGENT_PACKAGES } from "./agentPackages";

type Locked = Record<string, { version: string; resolved: string; integrity: string }>;
const locked = (JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Locked }).packages;
const field = (path: string, name: string) => (JSON.parse(readFileSync(path, "utf8")) as Record<string, string>)[name];

describe("the packages terminALL downloads", () => {
  it("are the ones it is built and tested with", () => {
    const claude = locked["node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64"];
    const codex = locked["node_modules/@openai/codex-darwin-arm64"];
    expect([AGENT_PACKAGES.claude.url, AGENT_PACKAGES.claude.integrity]).toEqual([claude.resolved, claude.integrity]);
    expect([AGENT_PACKAGES.codex.url, AGENT_PACKAGES.codex.integrity]).toEqual([codex.resolved, codex.integrity]);
    expect(claude.version).toBe(locked["node_modules/@anthropic-ai/claude-agent-sdk"].version);
    expect(AGENT_PACKAGES.claude.version).toBe(field("node_modules/@anthropic-ai/claude-agent-sdk/package.json", "claudeCodeVersion"));
    expect(AGENT_PACKAGES.codex.version).toBe(versionIn(codex.version));
  });
});
