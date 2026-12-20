import { describe, expect, it } from "vitest";
import { needsSignIn } from "@shared/agentAccounts";
import { taskCommand } from "@shared/terminal";
import { agentAccounts, readClaude, readCodex } from "./accounts";
import type { RunCli } from "./cli";
import { tempDir } from "../testing/fixtures";

const claude = (status: object) => JSON.stringify(status);

describe("an agent's sign-in", () => {
  it("reads Claude Code's status: the subscription and account, another way in, or none", () => {
    expect(readClaude(0, claude({ loggedIn: true, authMethod: "claude.ai", email: "ada@example.com", subscriptionType: "max" })))
      .toEqual({ agent: "claude", state: "subscription", account: "ada@example.com", plan: "Max" });
    expect(readClaude(0, claude({ loggedIn: true, authMethod: "console", email: "ada@example.com" })).state).toBe("other");
    expect(readClaude(1, claude({ loggedIn: false })).state).toBe("signed-out");
    expect(readClaude(127, "").state).toBe("signed-out");
    expect(readClaude(0, "something else").state).toBe("unknown");
  });

  it("reads Codex's status line", () => {
    expect(readCodex(0, "Logged in using ChatGPT\n")).toEqual({ agent: "codex", state: "subscription", account: "", plan: "ChatGPT" });
    expect(readCodex(0, "Logged in using an API key - sk-***\n").state).toBe("other");
    expect(readCodex(1, "Not logged in\n").state).toBe("signed-out");
    expect(readCodex(0, "").state).toBe("unknown");
  });

  it("asks each agent's own executable, in the drafts folder", async () => {
    const asked: [string[], string][] = [];
    const run: RunCli = async (args, cwd) => {
      asked.push([args, cwd]);
      return args.includes("auth") ? { code: 0, stdout: claude({ loggedIn: false }), stderr: "" } : { code: 1, stdout: "", stderr: "Not logged in" };
    };
    const dir = tempDir();
    const accounts = await agentAccounts({ claude: "/app/claude", codex: "/app/codex", grok: "" }, run, dir)();
    expect(accounts.map((a) => [a.agent, a.state])).toEqual([["claude", "signed-out"], ["codex", "signed-out"]]);
    expect(asked).toEqual([[["/app/claude", "auth", "status", "--json"], dir], [["/app/codex", "login", "status"], dir]]);
  });

  it("is asked for when an error says so", () => {
    for (const text of ["Not logged in · Please run /login", "Codex isn't signed in.", "401 Unauthorized", "Your session has expired"]) {
      expect(needsSignIn(text)).toBe(true);
    }
    expect(needsSignIn("Codex stopped with an error.")).toBe(false);
  });

  it("signs in and out with the agent's executable, quoted for the shell", () => {
    const exe = { claude: "/Apps/My Studio/claude", codex: "/it's/codex" };
    expect(taskCommand("claude-sign-in", exe)).toBe("'/Apps/My Studio/claude' auth login --claudeai");
    expect(taskCommand("codex-sign-out", exe)).toBe("'/it'\\''s/codex' logout");
    expect(taskCommand("github-sign-out", exe)).toBe("gh auth logout --hostname github.com");
  });
});
