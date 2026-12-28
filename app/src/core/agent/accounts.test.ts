import { describe, expect, it } from "vitest";
import { needsSignIn, signInMessage, signInNeeded } from "@shared/agentAccounts";
import { taskCommand } from "@shared/terminal";
import { agentAccounts, authFailure, readClaude, readCodex, readGrok, SignInRequired } from "./accounts";
import { cliError, cliProblem, type RunCli } from "./cli";
import { RpcError } from "../drivers/rpc";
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

  it("reads Grok's answer: signed in with the browser, with a key, or not", () => {
    const grok = (status: object) => JSON.stringify(status, null, 2);
    expect(readGrok(grok({ status: "authenticated", isAuthenticated: true, hasAccessToken: true, hasRefreshToken: true, userInfo: { email: "ada@example.com" } })))
      .toEqual({ agent: "grok", state: "subscription", account: "ada@example.com", plan: "" });
    expect(readGrok(grok({ isAuthenticated: true, hasAccessToken: true, hasRefreshToken: false })).state).toBe("other");
    expect(readGrok(grok({ isAuthenticated: false, message: "Not logged in" })).state).toBe("signed-out");
    expect(readGrok("error: unrecognized subcommand").state).toBe("unknown");
  });

  it("asks Grok where it is installed, and leaves it out where it isn't", async () => {
    const asked: string[][] = [];
    const run = (code: number): RunCli => async (args) => {
      asked.push(args);
      return { code: args[0] === "/app/grok" ? code : 0, stdout: "{\"isAuthenticated\": false}", stderr: "" };
    };
    const exe = { claude: "/app/claude", codex: "/app/codex", grok: "/app/grok" };
    expect((await agentAccounts(exe, run(0), tempDir())()).map((a) => a.agent)).toEqual(["claude", "codex", "grok"]);
    expect(asked).toContainEqual(["/app/grok", "whoami", "--format", "json"]);
    expect((await agentAccounts(exe, run(127), tempDir())()).map((a) => a.agent)).toEqual(["claude", "codex"]);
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

  it("is asked for when Claude Code's, Codex's or Grok's sign-in expired, was revoked or refused", () => {
    const signedOut = [
      // Claude Code
      "Invalid API key · Please run /login", "OAuth token has expired. Please obtain a new token or refresh your existing token.",
      "OAuth token revoked · Please run /login", "Failed to authenticate. API Error: 401 {\"type\":\"authentication_error\"}",
      "authentication_failed", "Failed to refresh the OAuth token",
      // Codex
      "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
      "Your refresh token was already used. Please log out and sign in again.",
      "Provided authentication token is expired. Please try signing in again.", "unexpected status 401 Unauthorized",
      "Not logged in. Run `codex login`.",
      // Grok
      "Authentication required", "Not authenticated: run grok login", "Your Grok session has expired, please sign in again.",
      "Invalid token", "Token revoked",
      // what terminALL itself says
      signInMessage("claude"), signInMessage("codex"), signInMessage("grok"),
    ];
    for (const text of signedOut) expect([text, needsSignIn(text)]).toEqual([text, true]);
  });

  it("isn't asked for by rate limits, the network, retries, a tool's or MCP server's sign-in, or a refused permission", () => {
    const other = [
      "429 Too Many Requests", "Rate limit reached: 401 requests per minute", "You've hit your usage limit.",
      "ECONNRESET", "fetch failed", "Couldn't reach the network.", "Request timed out",
      "401 Unauthorized — retrying in 2s", "Reconnecting... 2/5 (unexpected status 401)",
      "MCP server \"github\": 401 Unauthorized", "The github MCP server needs you to log in again.",
      "Tool call failed: 401 Unauthorized", "Permission denied", "EACCES: permission denied", "403 Forbidden",
      "The user denied this. Ask them what to do instead.", "gh auth login", "npm login", "Run npm login first.",
      "Grok reached its token limit.", "Unexpected token < in JSON at position 0", "Codex stopped with an error.",
    ];
    for (const text of other) expect([text, needsSignIn(text)]).toEqual([text, false]);
  });

  it("reads a sign-in from an error's code or status before its words", () => {
    expect(authFailure(new RpcError("Authentication required", -32000))).toBe(true);              // Grok's agent
    expect(authFailure({ message: "stream failed", codexErrorInfo: "unauthorized" })).toBe(true);
    expect(authFailure({ message: "x", codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } })).toBe(true);
    expect(authFailure(new RpcError("it failed", -32603, { codexErrorInfo: "unauthorized" }))).toBe(true);
    expect(authFailure({ type: "assistant", error: "authentication_failed" })).toBe(true);           // Claude Code's SDK
    expect(authFailure(new SignInRequired("grok"))).toBe(true);
    expect(authFailure({ message: "401 Unauthorized", codexErrorInfo: "unauthorized", willRetry: true })).toBe(false);
    expect(authFailure({ type: "system", subtype: "api_retry", error: "authentication_failed", error_status: 401 })).toBe(false);
    expect(authFailure({ message: "You've hit your usage limit.", codexErrorInfo: "usageLimitExceeded" })).toBe(false);
    expect(authFailure(new RpcError("Internal error", -32000))).toBe(false);
    expect(authFailure(null)).toBe(false);
  });

  it("gives a drafting agent's failed run a safe message, marked with whose sign-in it needs", () => {
    expect(cliProblem("codex", 1, "Error: refresh token expired for ada@example.com")).toBe("Codex sign-in expired. Sign in again.");
    expect(cliProblem("grok", 1, "Not authenticated: run grok login")).toBe("Grok sign-in expired. Sign in again.");
    expect(cliProblem("claude", 1, "Invalid API key · Please run /login")).toBe("Claude Code sign-in expired. Sign in again.");
    expect(cliError("grok", 1, "401 Unauthorized")).toMatchObject({ message: signInMessage("grok"), signIn: "grok" });
    expect(cliError("codex", 1, "rate limit reached").signIn).toBeUndefined();
    expect(cliError("codex", 1, "rate limit reached").message).toBe("Your Codex plan's usage limit is reached — try again after it resets.");
    expect(cliError("codex", 124, "").signIn).toBeUndefined();
    expect(signInNeeded("codex")).toEqual({ kind: "sign-in-needed", provider: "codex", message: "Codex sign-in expired. Sign in again." });
  });

  it("signs in and out with the agent's executable, quoted for the shell", () => {
    const exe = { claude: "/Apps/My Studio/claude", codex: "/it's/codex", grok: "/Users/x/.grok/bin/grok" };
    expect(taskCommand("claude-sign-in", exe)).toBe("'/Apps/My Studio/claude' auth login --claudeai");
    expect(taskCommand("grok-sign-in", exe)).toBe("'/Users/x/.grok/bin/grok' login");
    expect(taskCommand("codex-sign-out", exe)).toBe("'/it'\\''s/codex' logout");
    expect(taskCommand("github-sign-out", exe)).toBe("gh auth logout --hostname github.com");
  });
});
