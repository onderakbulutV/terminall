// Turns what Codex's server tells about a turn (its items as they start, grow and finish, its plan and its errors)
// into a chat's steps. The turn's end and the approval requests are the engine's.
import { codexUsage } from "../../agent/planUsage";
import type { AgentEvent, ToolStatus } from "@shared/agentHost";
import { signInMessage } from "@shared/agentAccounts";
import { authFailure } from "../../agent/accounts";
import { limitReached } from "../../agent/planLimit";
import { clip, firstLine, shortPath } from "../toolText";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

/** A command as you would type it: Codex runs it through `zsh -lc …` or `bash -lc '…'`, which says nothing. */
export function commandText(command: string): string {
  const wrapped = /^(?:\/bin\/)?(?:ba|z)?sh -l?c (?:'([\s\S]*)'|"([\s\S]*)"|([\s\S]*))$/.exec(command.trim());
  if (!wrapped) return command;
  if (wrapped[2] !== undefined) return wrapped[2].replace(/\\(["\\$`])/g, "$1");     // inside "…" the shell drops these backslashes
  return wrapped[1] ?? wrapped[3];
}

const WORD: Record<string, string> = { add: "Added", delete: "Deleted", update: "Changed" };

/** One file change in a line: "Added notes.txt". */
const changeLine = (change: Obj, root: string): string =>
  `${WORD[str(obj(change.kind).type)] ?? "Changed"} ${shortPath(str(change.path), root)}`;

const toolEvent = (id: string, tool: string, summary: string, status: ToolStatus, output?: string): AgentEvent =>
  ({ type: "tool", id, tool, summary, status, ...(output === undefined ? {} : { output }) });

const STEP_MARK: Record<string, string> = { completed: "✓", inProgress: "›" };

export class CodexReader {
  /** The changes each file-change item makes (its approval request names only the item). */
  private readonly changes = new Map<string, Obj[]>();
  /** This turn's error said Codex's sign-in is needed (the engine resets it for each turn). */
  signedOut = false;
  /** … or that the plan is used up. */
  limited = false;
  /** Its sub-agents by their thread: their task and model. */
  private readonly subs = new Map<string, { task: string; model: string; effort?: string }>();

  constructor(private readonly emit: (event: AgentEvent) => void, private readonly root: string) {}

  /** One notification; true when the conversation changed. */
  take(method: string, params: unknown): boolean {
    const p = obj(params);
    switch (method) {
      case "item/started": return this.item(obj(p.item), false);
      case "item/completed": return this.item(obj(p.item), true);
      case "item/agentMessage/delta": this.emit({ type: "reply.delta", id: str(p.itemId), text: str(p.delta) }); return true;
      case "account/rateLimits/updated":
        for (const usage of codexUsage(p.rateLimits)) this.emit({ type: "usage", ...usage });
        return false;
      case "turn/plan/updated": {
        const steps = list(p.plan);
        this.emit(toolEvent(`plan-${str(p.turnId)}`, "To-do", `${steps.filter((s) => s.status === "completed").length} of ${steps.length} done`,
          steps.every((s) => s.status === "completed") ? "done" : "running",
          steps.map((s) => `${STEP_MARK[str(s.status)] ?? "○"} ${str(s.step)}`).join("\n")));
        return true;
      }
      case "error": {
        if (p.willRetry) return false;
        if (authFailure(p.error)) {
          this.signedOut = true;
          this.emit({ type: "note", text: signInMessage("codex"), tone: "error", signIn: "codex" });
          return true;
        }
        if (limitReached(p.error)) this.limited = true;
        this.emit({ type: "note", text: str(obj(p.error).message) || "Codex reported an error.", tone: "error", ...(this.limited ? { limited: true } : {}) });
        return true;
      }
      default: return false;
    }
  }

  /** What a file-change approval asks about: one line, and every change in full. */
  fileChange(itemId: string): { summary: string; detail: string; paths: string[] } {
    const changes = this.changes.get(itemId) ?? [];
    return {
      paths: changes.map((ch) => str(ch.path)).filter(Boolean),
      summary: changes.map((ch) => changeLine(ch, this.root)).join(", ") || "Files in this folder",
      detail: changes.map((ch) => `${changeLine(ch, this.root)}\n${str(ch.diff).slice(0, 2000)}`).join("\n\n"),
    };
  }

  /** A call between agents: a spawned sub-agent is told with its task and model, and one whose state is known as ended. */
  private collab(i: Obj): void {
    if (i.tool === "spawnAgent") {
      for (const thread of Array.isArray(i.receiverThreadIds) ? i.receiverThreadIds.map(String) : []) {
        const sub = { task: firstLine(str(i.prompt), 120) || "a sub-agent", model: str(i.model),
          ...(str(i.reasoningEffort) ? { effort: str(i.reasoningEffort) } : {}) };
        this.subs.set(thread, sub);
        this.emit({ type: "subagent", id: thread, ...sub, status: "running" });
      }
    }
    for (const [thread, state] of Object.entries(obj(i.agentsStates))) {
      const sub = this.subs.get(thread);
      const s = str(obj(state).status);
      if (!sub || !["completed", "shutdown", "errored", "interrupted", "notFound"].includes(s)) continue;
      this.emit({ type: "subagent", id: thread, ...sub, status: s === "completed" || s === "shutdown" ? "done" : "failed" });
    }
  }

  private item(i: Obj, done: boolean): boolean {
    const id = str(i.id);
    const status = (s: unknown, ok = true): ToolStatus =>
      s === "failed" || s === "declined" || !ok ? "error" : s === "completed" ? "done" : "running";
    switch (i.type) {
      case "agentMessage":
        this.emit({ type: "reply", id, text: str(i.text), live: !done });
        return true;
      case "commandExecution": {
        const exit = typeof i.exitCode === "number" ? i.exitCode : 0;
        const output = i.status === "declined" ? "Not run: you declined it." : clip(str(i.aggregatedOutput));
        this.emit(toolEvent(id, "Command", firstLine(commandText(str(i.command))), status(i.status, exit === 0), output));
        return true;
      }
      case "fileChange": {
        const changes = list(i.changes);
        this.changes.set(id, changes);
        const lines = changes.map((ch) => changeLine(ch, this.root));
        this.emit(toolEvent(id, "Edit", lines.join(", "), status(i.status), i.status === "declined" ? "Not changed: you declined it." : clip(lines.join("\n"))));
        return true;
      }
      case "mcpToolCall": {
        const result = list(obj(i.result).content).map((b) => str(b.text)).filter(Boolean).join("\n") || str(obj(i.error).message);
        this.emit(toolEvent(id, `${str(i.server)} › ${str(i.tool)}`, firstLine(JSON.stringify(i.arguments ?? {}), 120), status(i.status), clip(result)));
        return true;
      }
      case "webSearch":
        this.emit(toolEvent(id, "Web search", str(i.query), done ? "done" : "running"));
        return true;
      case "collabAgentToolCall":                 // its own sub-agents: told apart, the chat doesn't change
        this.collab(i);
        return false;
      case "subAgentActivity": {
        const thread = str(i.agentThreadId);
        const named = str(i.agentPath).split("/").filter(Boolean).at(-1)?.replace(/[_-]+/g, " ") ?? "";
        const sub = this.subs.get(thread) ?? { task: named || "a sub-agent", model: "" };
        if (str(i.model)) sub.model = str(i.model);
        if (str(i.reasoningEffort)) sub.effort = str(i.reasoningEffort);
        this.subs.set(thread, sub);
        this.emit({ type: "subagent", id: thread, ...sub, status: i.kind === "completed" ? "done" : i.kind === "interrupted" ? "failed" : "running" });
        return false;
      }
      default:
        return false;                     // your own message (already shown), its reasoning and the rest stay out
    }
  }
}
