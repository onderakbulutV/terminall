// Claude Code in the background: `claude -p` speaking stream-json both ways. Whatever its permission settings don't
// already allow comes to terminALL as a `can_use_tool` control request (the host answers permission prompts), and
// becomes an Approval here.
import { toolDetail, toolSummary } from "../../claude/records";
import { arr, isObject, obj, str, type Json } from "../../json";
import { cpLen, cpSlice } from "../text";
import { activity, approval, message, resolved, started } from "./events";
import { oneLine, splitLines, strip } from "./lines";
import { ProcessRun } from "./processRun";

const LINE = 300;              // characters of an activity or an error
const TITLE = 200;             // characters of an approval's title
export const DETAIL = 4000;    // characters of an approval's detail

/** A request id as Python's str(x or "") writes it. */
const idText = (value: unknown): string => (value ? String(value) : "");

export class ClaudeRun extends ProcessRun {
  readonly agent = "claude";
  readonly binary = "claude";
  private began = false;
  private pending = new Map<string, Json>();   // request id -> the tool input it asked about
  private tasks = new Set<string>();           // its background tasks still running (Bash in the background)

  argv(binary: string): string[] {
    // AskUserQuestion is left out: a question would wait on a dialog no one sees; asked in its answer instead,
    // it reaches the user (and the next step of a chain)
    return [binary, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--permission-prompt-tool", "stdio", "--disallowedTools", "AskUserQuestion", ...(this.model ? ["--model", this.model] : []),
      ...(this.effort ? ["--effort", this.effort] : [])];
  }

  begin(prompt: string): void {
    this.send({ type: "user", message: { role: "user", content: prompt } });
  }

  handle(m: Json): void {
    const kind = m.type;
    if (kind === "system" && m.subtype === "init") {
      if (!this.began) {
        this.began = true;
        this.onEvent(started(idText(m.session_id)));
      }
    } else if (kind === "system" && m.subtype === "background_tasks_changed") {
      this.tasks = new Set(arr(m.tasks).filter(isObject).map((t) => String(t.task_id)));
    } else if (kind === "assistant") {
      this.readAssistant(obj(m.message));
    } else if (kind === "control_request") {
      this.control(m);
    } else if (kind === "control_cancel_request") {
      const rid = idText(m.request_id);
      if (this.pending.delete(rid)) this.onEvent(resolved(rid));
    } else if (kind === "result") {
      this.readResult(m);
    }
  }

  private readAssistant(msg: Json): void {
    for (const block of arr(msg.content).map(obj)) {
      if (block.type === "text" && strip(str(block.text))) {
        this.onEvent(message(strip(str(block.text))));
      } else if (block.type === "tool_use") {
        const name = str(block.name);
        this.onEvent(activity(oneLine(`${name} ${toolSummary(name, obj(block.input), this.system.home)}`, LINE)));
      }
    }
  }

  private readResult(m: Json): void {
    const ok = m.subtype === "success" && !m.is_error;
    const answer = str(m.result);
    if (ok && this.tasks.size) {
      // its turn is over but a task it started in the background still runs: when that ends, Claude takes a new
      // turn by itself and answers then. Ending the run now would lose both.
      const n = this.tasks.size;
      this.onEvent(activity(`waits for ${n} background task${n !== 1 ? "s" : ""} it started`));
      return;
    }
    const error = ok ? "" : oneLine(answer || idText(m.subtype) || "it stopped with an error", LINE);
    void this.finish(ok, ok ? strip(answer) : "", error);
  }

  private control(m: Json): void {
    const rid = idText(m.request_id);
    const request = obj(m.request);
    if (request.subtype !== "can_use_tool") {
      // nothing else is offered to it (no hooks, no SDK servers): say so rather than leave it waiting
      this.send({ type: "control_response", response: { subtype: "error", request_id: rid,
        error: "terminALL doesn't handle this request." } });
      return;
    }
    const tool = str(request.tool_name);
    const name = str(request.display_name) || tool || "a tool";
    const input = obj(request.input);
    this.pending.set(rid, input);
    const title = oneLine(str(request.description) || `${name} ${toolSummary(tool, input, this.system.home)}`, TITLE);
    this.onEvent(approval(rid, tool || name, title, changeDetail(tool, input)));   // the tool's own name: what auto mode checks
  }

  reply(approvalId: string, allow: boolean): boolean {
    const input = this.pending.get(approvalId);
    if (input === undefined) return false;
    this.pending.delete(approvalId);
    const decision = allow
      ? { behavior: "allow", updatedInput: input }
      : { behavior: "deny", message: "The user denied this in terminALL." };
    this.send({ type: "control_response", response: { subtype: "success", request_id: approvalId, response: decision } });
    this.onEvent(resolved(approvalId));
    return true;
  }
}

/** At most DETAIL characters, saying how many more there were. */
export function capped(text: string): string {
  const n = cpLen(text);
  return n <= DETAIL ? text : cpSlice(text, 0, DETAIL) + `\n… (${(n - DETAIL).toLocaleString("en-US")} more characters not shown)`;
}

/** What the user approves, in full: the command, or the file and the text it changes. */
export function changeDetail(tool: string, input: Json): string {
  const path = str(input.file_path) || str(input.notebook_path);
  if (tool === "Edit" || tool === "MultiEdit") {
    const edits = Array.isArray(input.edits) ? input.edits.map(obj) : [input];
    const parts = [path];
    for (const e of edits) {
      const old = splitLines(text(e.old_string)).map((x) => "- " + x);
      const now = splitLines(text(e.new_string)).map((x) => "+ " + x);
      parts.push([...old, ...now].join("\n"));
    }
    return capped(parts.join("\n\n"));
  }
  if (tool === "Write") return capped(`${path} (whole file)\n\n${text(input.content)}`);
  return capped(toolDetail(tool, input));
}

/** A field as Python's str() shows it, "" when it is missing. */
const text = (value: unknown): string => (value === undefined ? "" : typeof value === "string" ? value : String(value));
