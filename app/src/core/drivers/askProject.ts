// A driver that first shows you what the project would make the agent run by itself. With your first message it asks, once
// for the same commands; when you deny it, the agent works without the project's own settings.
import { randomUUID } from "node:crypto";
import { agentName, type AgentId } from "@shared/agents";
import type { AgentDriver, DriverFactory, DriverHost, DriverStart } from "@shared/agentHost";
import { isSignInProvider } from "@shared/agentAccounts";
import { problemText } from "@shared/problems";
import { authFailure } from "../agent/accounts";
import { commandsKey, projectCommands, type ProjectCommand } from "./projectCommands";
import type { ProjectTrust } from "./projectTrust";

/** The name its question goes by: auto mode never answers it (safety.ts). */
export const PROJECT_COMMANDS = "ProjectCommands";

export const askProject = (agent: AgentId, driver: DriverFactory, trust: ProjectTrust, find = projectCommands): DriverFactory => async (start, host) => {
  const found = find(agent, start.cwd);
  const key = found.length ? commandsKey(agent, start.cwd, found) : "";
  return !key || trust.has(key) ? driver(start, host) : new Asking(agent, driver, start, host, found, () => trust.add(key));
};

/** What else it then leaves out, or still reads. */
const WITHOUT: Partial<Record<AgentId, string>> = { claude: ", tool servers and skills, and still reads CLAUDE.md", codex: " and AGENTS.md" };

class Asking implements AgentDriver {
  private inner: AgentDriver | null = null;
  private queue: string[] = [];
  private asked = "";
  private answered = false;
  private closed = false;

  constructor(private readonly agent: AgentId, private readonly driver: DriverFactory, private readonly start: DriverStart, private readonly host: DriverHost,
    private readonly found: ProjectCommand[], private readonly remember: () => void) {}

  send(text: string): void {
    if (this.inner) return this.inner.send(text);
    this.queue.push(text);
    if (this.asked || this.answered) return;
    this.asked = randomUUID();
    const n = this.found.length, input: Record<string, unknown> = {};
    for (const c of this.found) input[c.what] = input[c.what] === undefined ? c.runs : `${String(input[c.what])}\n  ${c.runs}`;
    input["If you allow"] = "they run now and next time, until they change.";
    input["If you deny"] = `${agentName(this.agent)} works without this project's own settings${WITHOUT[this.agent] ?? ""}.`;
    this.host.emit({ type: "permission", id: this.asked, tool: "this project's own commands", summary: `${n} that ${n === 1 ? "runs" : "run"} without asking`,
      detail: Object.entries(input).map(([what, runs]) => `${what === "If you allow" ? "\n" : ""}${what}: ${String(runs)}`).join("\n"),
      action: { kind: "tool", name: PROJECT_COMMANDS, input, description: "run this project's own commands" } });
  }

  answer(id: string, allow: boolean, why?: string): void {
    if (this.inner) return this.inner.answer(id, allow, why);
    if (!id || id !== this.asked) return;
    this.asked = "";
    this.answered = true;
    this.host.emit({ type: "permission.answered", id, allowed: allow });
    if (allow) {
      try { this.remember(); } catch (e) { console.error("Allowed project commands couldn't be kept:", e); }     // it is asked again next time
    } else this.host.emit({ type: "note", text: `${agentName(this.agent)} works without this project's own settings${WITHOUT[this.agent] ?? ""}.`, tone: "info" });
    void this.begin(!allow);
  }

  private async begin(withoutProject: boolean): Promise<void> {
    try {
      const inner = await this.driver({ ...this.start, ...(withoutProject ? { withoutProject } : {}) }, this.host);
      if (this.closed) return inner.close();
      this.inner = inner;
      for (const text of this.queue.splice(0)) inner.send(text);
    } catch (e) {
      if (this.closed) return;
      const signIn = authFailure(e) && isSignInProvider(this.agent) ? { signIn: this.agent } : {};
      this.host.emit({ type: "note", text: `${agentName(this.agent)} couldn't start: ${problemText(e)}`, tone: "error", ...signIn });
      this.host.emit({ type: "ended" });
    }
  }

  async interrupt(): Promise<void> {
    if (this.inner) return this.inner.interrupt();
    this.queue = [];
    if (this.asked) this.host.emit({ type: "permission.answered", id: this.asked, allowed: false });
    this.asked = "";                                   // your next message asks again
    this.host.emit({ type: "turn.done", status: "interrupted" });
  }

  steer(text: string): Promise<boolean> {
    return this.inner?.steer?.(text) ?? Promise.resolve(false);
  }

  close(): void {
    this.closed = true;
    this.queue = [];
    this.inner?.close();
  }
}
