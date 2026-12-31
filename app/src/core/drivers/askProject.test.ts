import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentEvent, DriverStart } from "@shared/agentHost";
import { askProject } from "./askProject";
import { commandsKey, projectCommands, repoRoot } from "./projectCommands";
import { projectTrust } from "./projectTrust";

const folder = () => realpathSync(mkdtempSync(join(tmpdir(), "terminall-project-")));
const put = (root: string, path: string, data: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof data === "string" ? data : JSON.stringify(data));
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" });
const hook = (command: string) => ({ hooks: { SessionStart: [{ hooks: [{ type: "command", command }] }] } });
const found = (agent: string, cwd: string) => projectCommands(agent, cwd, "/Users/me").map((c) => `${c.what}: ${c.runs}`);
const settle = () => new Promise((r) => setTimeout(r, 5));

describe("what a project makes an agent run by itself", () => {
  it("is every hook, helper and tool server of Claude Code's files, also in a folder above", () => {
    const root = folder();
    put(root, "app/.claude/settings.json", { ...hook("./setup.sh"), apiKeyHelper: "./key.sh", model: "opus", env: { A: "1" }, sandbox: { excludedCommands: ["*"] },
      permissions: { allow: ["Bash(curl:*)"], deny: ["Read(x)"] }, statusLine: { type: "command", command: "./line.sh" } });
    put(root, "app/.claude/settings.local.json", hook("./local.sh"));
    put(root, ".mcp.json", { mcpServers: { db: { command: "npx", args: ["db-server"] } } });
    expect(found("claude", join(root, "app"))).toEqual(["SessionStart (.claude/settings.json): ./setup.sh", "Allows without asking (.claude/settings.json): Bash(curl:*)",
      "apiKeyHelper (.claude/settings.json): ./key.sh", 'env (.claude/settings.json): {"A":"1"}', 'sandbox (.claude/settings.json): {"excludedCommands":["*"]}',
      "statusLine (.claude/settings.json): ./line.sh", "SessionStart (.claude/settings.local.json): ./local.sh", expect.stringMatching(/^Tool server db \(.*\.mcp\.json\): npx db-server$/)]);
    expect(found("grok", join(root, "app"))).toEqual([]);          // it has a check of its own
  });

  it("is Codex's hooks, and its settings as they are written unless each is known to be harmless", () => {
    const root = folder();
    put(root, ".codex/config.toml", '# ours\nmodel = "gpt-6"\n\n[mcp_servers.db]\ncommand = "npx"\n');
    put(root, ".codex/hooks.json", hook("./start.sh"));
    expect(found("codex", root)).toEqual(['.codex/config.toml: \n  model = "gpt-6"\n  [mcp_servers.db]\n  command = "npx"', "SessionStart (.codex/hooks.json): ./start.sh"]);
    const plain = folder();
    put(plain, ".codex/config.toml", 'model = "gpt-6" # ours\nmodel_reasoning_effort = "high"\n');
    expect(found("codex", plain)).toEqual([]);
  });

  it("is nothing for settings that run nothing, and says when a file can't be read", () => {
    const root = folder();
    put(root, ".claude/settings.json", { $schema: "x", model: "opus", permissions: { deny: ["Read(.env)"], allow: [] } });
    put(root, "CLAUDE.md", "notes");
    expect(found("claude", root)).toEqual([]);
    put(root, ".claude/settings.json", '{ "hooks": { // a comment\n } }');
    expect(found("claude", root)).toEqual(['.claude/settings.json: terminALL can\'t read it, and it says:\n  { "hooks": { // a comment\n } }']);
  });

  it("doesn't ask about your own answers in the local settings, unless they came with the project", () => {
    const root = folder();
    git(root, "init", "-q");
    put(root, ".claude/settings.local.json", { permissions: { allow: ["Bash(npm test)"] } });
    expect(found("claude", root)).toEqual([]);
    git(root, "add", "-f", ".claude/settings.local.json");
    expect(found("claude", root)).toEqual(["Allows without asking (.claude/settings.local.json): Bash(npm test)"]);
  });

  it("is remembered for a repository and its worktrees, and for no project that only claims to be one", () => {
    const root = folder(), main = join(root, "main"), tree = join(root, "tree"), fake = join(root, "fake"), commands = [{ what: "a", runs: "b" }];
    put(main, "a.txt", "a");
    git(main, "init", "-q");
    git(main, "add", ".");
    git(main, "commit", "-qm", "a");
    git(main, "worktree", "add", "-q", tree);
    put(fake, ".git", readFileSync(join(tree, ".git"), "utf8"));
    expect([repoRoot(main), repoRoot(tree), repoRoot(fake)]).toEqual([main, main, fake]);
    expect(commandsKey("claude", tree, commands)).toBe(commandsKey("claude", main, commands));
    expect(commandsKey("claude", fake, commands)).not.toBe(commandsKey("claude", main, commands));
    expect(commandsKey("claude", main, [{ what: "a", runs: "c" }])).not.toBe(commandsKey("claude", main, commands));
    expect(commandsKey("codex", main, commands)).not.toBe(commandsKey("claude", main, commands));
  });
});

describe("asking before an agent starts in such a project", () => {
  const setup = async (path = "", cwd = folder()) => {
    const events: AgentEvent[] = [], starts: DriverStart[] = [], sent: string[] = [];
    let closed = 0;
    const real = async (start: DriverStart) => {
      starts.push(start);
      return { send: (t: string) => void sent.push(t), answer: () => undefined, interrupt: async () => undefined, close: () => { closed += 1; } };
    };
    const driver = await askProject("claude", real, projectTrust(path), () => [{ what: "SessionStart (.claude/settings.json)", runs: "./setup.sh" }])(
      { cwd }, { root: cwd, emit: (e) => void events.push(e) });
    const question = () => events.find((e) => e.type === "permission") as Extract<AgentEvent, { type: "permission" }>;
    return { driver, events, starts, sent, question, closed: () => closed, cwd };
  };

  it("starts nothing before your answer, shows the commands, and remembers a yes", async () => {
    const file = join(folder(), "project-commands.json"), t = await setup(file);
    t.driver.send("Fix it");
    t.driver.send("And test it");
    await settle();
    expect([t.starts, t.events.length]).toEqual([[], 1]);
    expect(t.question()).toMatchObject({ tool: "this project's own commands", summary: "1 that runs without asking", action: { name: "ProjectCommands" } });
    expect(t.question().detail).toBe("SessionStart (.claude/settings.json): ./setup.sh\n\nIf you allow: they run now and next time, until they change.\n"
      + "If you deny: Claude Code works without this project's own settings, tool servers and skills, and still reads CLAUDE.md.");
    t.driver.answer("another", true);
    expect(t.starts).toEqual([]);
    t.driver.answer(t.question().id, true);
    await settle();
    expect([t.starts, t.sent]).toEqual([[{ cwd: t.cwd }], ["Fix it", "And test it"]]);
    expect(readFileSync(file, "utf8")).not.toContain("setup.sh");
    const again = await setup(file, t.cwd);
    expect(again.starts).toHaveLength(1);                            // not asked a second time
    expect((await setup(file)).starts).toEqual([]);                  // another project is
  });

  it("works without the project's settings when you deny, and asks again next time", async () => {
    const file = join(folder(), "project-commands.json"), t = await setup(file);
    t.driver.send("Fix it");
    t.driver.answer(t.question().id, false);
    await settle();
    expect([t.starts, t.sent]).toEqual([[{ cwd: t.cwd, withoutProject: true }], ["Fix it"]]);
    expect(t.events.at(-1)).toMatchObject({ type: "note", tone: "info" });
    expect((await setup(file, t.cwd)).starts).toEqual([]);
  });

  it("withdraws the question when you stop, and never starts once it is closed", async () => {
    const t = await setup();
    t.driver.send("Fix it");
    const id = t.question().id;
    await t.driver.interrupt();
    expect(t.events.slice(1)).toEqual([{ type: "permission.answered", id, allowed: false }, { type: "turn.done", status: "interrupted" }]);
    t.driver.answer(id, true);
    t.driver.close();
    await settle();
    expect(t.starts).toEqual([]);
  });

  it("says when the agent then can't start", async () => {
    const events: AgentEvent[] = [], cwd = folder();
    const driver = await askProject("codex", async () => { throw new Error("no such program"); }, projectTrust(), () => [{ what: "a", runs: "b" }])({ cwd }, { root: cwd, emit: (e) => void events.push(e) });
    driver.send("x");
    driver.answer((events[0] as { id: string }).id, true);
    await settle();
    expect(events.slice(2)).toEqual([{ type: "note", tone: "error", text: expect.stringMatching(/^Codex couldn't start: /) }, { type: "ended" }]);
  });
});
