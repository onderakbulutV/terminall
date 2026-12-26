import { describe, expect, it } from "vitest";
import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentInstall } from "@shared/agentInstalls";
import { connectedAgents, isDone, isNewHere, offeredProjects, openStep, whyNotYet } from "./steps";

const install = (agent: "claude" | "codex", state: AgentInstall["state"] = "ready") => ({ agent, state }) as AgentInstall;
const account = (agent: "claude" | "codex", state: AgentAccount["state"]) => ({ agent, state }) as AgentAccount;
const nothing = { connected: [], folder: false };

describe("the first steps", () => {
  it("open one after another as they are done, or skipped", () => {
    expect(openStep(nothing, null)).toBe("connect");
    expect(openStep(nothing, null, ["connect"])).toBe("folder");
    expect(openStep({ connected: ["claude"], folder: false }, null)).toBe("folder");
    expect(openStep({ connected: ["claude"], folder: true }, null)).toBe("ask");
    expect(openStep(nothing, null, ["connect", "folder"])).toBe("ask");
  });

  it("let any of them be opened again", () => {
    expect(openStep({ connected: ["claude"], folder: true }, "connect")).toBe("connect");
    expect(isDone("ask", { connected: ["claude"], folder: true })).toBe(false);
  });

  it("count an agent as connected once it is installed and signed in", () => {
    const accounts = [account("claude", "subscription"), account("codex", "signed-out")];
    expect(connectedAgents([install("claude"), install("codex")], accounts)).toEqual(["claude"]);
    expect(connectedAgents([install("claude", "missing")], accounts)).toEqual([]);
    expect(connectedAgents(null, null)).toEqual([]);
  });

  it("say what is missing before the first request", () => {
    expect(whyNotYet(nothing)).toBe("Connect a coding agent first.");
    expect(whyNotYet({ connected: ["codex"], folder: false })).toBe("Choose a folder first.");
    expect(whyNotYet({ connected: ["codex"], folder: true })).toBe("");
  });

  it("offer the latest folders, not the home folder or one that was added", () => {
    const projects = ["/home", "/a", "/b", "/c", "/d", "/e", "/f"].map((path) => ({ name: path, path }));
    expect(offeredProjects(projects, "/home", []).map((p) => p.path)).toEqual(["/a", "/b", "/c", "/d", "/e"]);
    const added = [{ id: "w", name: "a", folders: ["/a"] }];
    expect(offeredProjects(projects, "/home", added).map((p) => p.path)).toEqual(["/b", "/c", "/d", "/e", "/f"]);
  });

  it("open by themselves once, for someone new", () => {
    const fresh = { seen: false, demo: false, workspaces: 0, chats: 0 };
    expect(isNewHere(fresh)).toBe(true);
    for (const known of [{ seen: true }, { demo: true }, { workspaces: 1 }, { chats: 2 }]) expect(isNewHere({ ...fresh, ...known })).toBe(false);
  });
});
