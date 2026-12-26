import { describe, expect, it, vi } from "vitest";
import type { AgentInstall } from "@shared/agentInstalls";

vi.mock("electron", () => ({ ipcMain: { handle: () => {} } }));
const { toolVersions } = await import("./agentSetup");

const installed = (agent: "claude" | "codex", version: string): AgentInstall =>
  ({ agent, state: "ready", own: false, version, update: "", tooOld: "", progress: 0, size: 0 });
const clis = { list: () => [installed("claude", "2.1.358"), installed("codex", "0.177.4")], install: async () => "", cancel: () => {} };

describe("the installed tools", () => {
  it("are the ones that answer, with Grok beside Claude Code and Codex", async () => {
    const tools = { draftsDir: "/tmp/terminall-agent-drafts", find: (name: string) => (name === "codex" ? null : `/bin/${name}`),
      run: async ([path]: string[]) => ({ code: 0, stdout: path.endsWith("grok") ? "grok 0.5.1" : "2.1.358 (Claude Code)", stderr: "" }) };
    expect(await toolVersions({ tools, clis, demo: false })).toEqual({ "claude-code": "v2.1.358", codex: null, grok: "v0.5.1" });
  });

  it("are the demo's own in the demo, where nothing is started", async () => {
    const tools = { draftsDir: "", find: () => { throw new Error("not in the demo"); }, run: () => { throw new Error("not in the demo"); } };
    expect(await toolVersions({ tools, clis, demo: true })).toEqual({ "claude-code": "v2.1.358", codex: "v0.177.4", grok: null });
  });
});
