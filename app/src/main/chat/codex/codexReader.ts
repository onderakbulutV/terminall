// Turns what Codex's SDK streams (thread and turn events, and the items in them) into a chat's steps.
import type { Conversation, ToolStatus } from "../conversation";
import { clip, firstLine, shortPath } from "../toolText";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

/** A command as you would type it: Codex runs it through `bash -lc '…'`, which says nothing. */
export function commandText(command: string): string {
  const wrapped = /^(?:\/bin\/)?(?:ba|z)?sh -l?c ['"]([\s\S]*)['"]$/.exec(command.trim());
  return wrapped ? wrapped[1] : command;
}

const WORD: Record<string, string> = { add: "Added", delete: "Deleted", update: "Changed" };

export class CodexReader {
  constructor(private readonly c: Conversation) {}

  /** One event from the SDK; true when the conversation changed. */
  take(event: unknown): boolean {
    const e = obj(event);
    switch (e.type) {
      case "thread.started": this.c.started(str(e.thread_id)); return true;
      case "item.started": case "item.updated": case "item.completed": return this.item(obj(e.item), e.type === "item.completed");
      case "turn.completed": this.c.idle(); return true;
      case "turn.failed": this.c.note(str(obj(e.error).message) || "Codex stopped with an error.", "error"); this.c.idle(); return true;
      case "error": this.c.note(str(e.message) || "Codex reported an error.", "error"); return true;
      default: return false;
    }
  }

  private item(i: Obj, done: boolean): boolean {
    const id = str(i.id);
    const status = (s: unknown, ok = true): ToolStatus => (s === "failed" || !ok ? "error" : s === "completed" ? "done" : "running");
    switch (i.type) {
      case "agent_message":
        this.c.reply(id, str(i.text), !done);
        return true;
      case "command_execution": {
        const exit = typeof i.exit_code === "number" ? i.exit_code : 0;
        this.c.tool(id, "Command", firstLine(commandText(str(i.command))), status(i.status, exit === 0), clip(str(i.aggregated_output)));
        return true;
      }
      case "file_change": {
        const changes = list(i.changes).map((ch) => `${WORD[str(ch.kind)] ?? "Changed"} ${shortPath(str(ch.path), this.c.root)}`);
        this.c.tool(id, "Edit", changes.join(", "), status(i.status), changes.join("\n"));
        return true;
      }
      case "mcp_tool_call": {
        const result = list(obj(i.result).content).map((b) => str(b.text)).filter(Boolean).join("\n") || str(obj(i.error).message);
        this.c.tool(id, `${str(i.server)} › ${str(i.tool)}`, firstLine(JSON.stringify(i.arguments ?? {}), 120), status(i.status), clip(result));
        return true;
      }
      case "web_search":
        this.c.tool(id, "Web search", str(i.query), done ? "done" : "running");
        return true;
      case "todo_list": {
        const items = list(i.items);
        this.c.tool(id, "To-do", `${items.filter((t) => t.completed).length} of ${items.length} done`, done ? "done" : "running",
          items.map((t) => `${t.completed ? "✓" : "○"} ${str(t.text)}`).join("\n"));
        return true;
      }
      case "error":
        this.c.note(str(i.message), "error");
        return true;
      default:
        return false;                                       // its reasoning stays out of the chat
    }
  }
}
