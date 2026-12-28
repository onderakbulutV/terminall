// The list of agents.
import { describe, expect, it } from "vitest";
import { AGENT_IDS, AGENTS, agentName, agentShort, CHAT_AGENTS, isAgentId, isChatAgent, kindName, PACKAGED_AGENTS, supervisorAgent, supervisorId } from "./agents";
import { agentCommand, taskCommand, TASKS } from "./terminal";

describe("the coding agents", () => {
  it("each have a command, names, and a sign-in and sign-out of their own", () => {
    for (const a of AGENT_IDS) {
      const { name, short, command, signIn, signOut, installs, help } = AGENTS[a];
      expect([a, name && short && command && signIn && signOut ? "ok" : "missing"]).toEqual([a, "ok"]);
      expect([a, installs || Boolean(help)]).toEqual([a, true]);          // else nobody knows how to get it
      expect(TASKS).toHaveProperty([`${a}-sign-in`]);
      expect(agentCommand(a, "0123456789abcdef")).toContain("0123456789abcdef");
      expect(supervisorAgent(supervisorId(a))).toBe(a);
    }
    expect([agentName("grok"), agentShort("claude"), agentName("someone"), kindName("terminal")]).toEqual(["Grok", "Claude", "someone", "Terminal"]);
    expect([isAgentId("toString"), isChatAgent("claude"), PACKAGED_AGENTS, CHAT_AGENTS.length > 0]).toEqual([false, true, ["claude", "codex"], true]);
  });

  it("are started, continued and signed in with their own commands", () => {
    expect([agentCommand("claude"), agentCommand("claude", "abcdefgh"), agentCommand("codex", "abcdefgh"), agentCommand("grok", "abcdefgh")])
      .toEqual(["claude", "claude --resume abcdefgh", "codex resume abcdefgh", "grok --resume abcdefgh"]);
    const exe = { claude: "/a/claude", codex: "/a/codex", grok: "/it's/grok" };
    expect(taskCommand("claude-sign-in", exe)).toBe("'/a/claude' auth login --claudeai");
    expect(taskCommand("grok-sign-out", exe)).toBe("'/it'\\''s/grok' logout");
  });
});
