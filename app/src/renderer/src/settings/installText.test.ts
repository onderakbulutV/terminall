import { describe, expect, it } from "vitest";
import type { AgentInstall } from "@shared/agentInstalls";
import { copyText, installText } from "./installText";

const install = (part: Partial<AgentInstall>): AgentInstall =>
  ({ agent: "claude", state: "missing", own: false, version: "", update: "", tooOld: "", progress: 0, size: 160_566_731, ...part });

describe("an agent's row", () => {
  it("says what is needed before the agent can run, and nothing once it can", () => {
    expect(installText(install({}))).toBe("Not installed · 161 MB download");
    expect(installText(install({ tooOld: "2.1.300" }))).toBe("Version 2.1.300 is too old · 161 MB download");
    expect(installText(install({ state: "downloading", progress: 0.436 }))).toBe("Downloading… 43%");
    expect(installText(install({ state: "unpacking" }))).toBe("Installing…");
    expect(installText(install({ state: "restart" }))).toBe("Restart terminALL to use it");
    expect(installText(install({ state: "ready", version: "2.1.358" }))).toBe("");
  });

  it("names whose copy runs", () => {
    expect(copyText(install({ state: "ready", own: true, version: "2.1.360" }))).toBe("Version 2.1.360, the copy you installed.");
    expect(copyText(install({ state: "ready", version: "2.1.358" }))).toBe("Version 2.1.358, terminALL's own copy.");
  });
});
