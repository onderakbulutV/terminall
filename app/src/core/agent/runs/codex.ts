// Codex in the background: `codex app-server`, JSON-RPC over stdio. One thread, one turn, then the server is
// ended. Commands and file changes its approval policy doesn't allow arrive as server requests, and become
// Approvals here.
import { arr, isObject, obj, str, type Json } from "../../json";
import { cpLen, cpSlice } from "../text";
import { activity, approval, message, resolved, started } from "./events";
import { oneLine, strip } from "./lines";
import { ProcessRun } from "./processRun";

/** Server requests that are approvals: method -> the kind, and the decision words for yes and no. */
export const APPROVALS = new Map<string, { kind: string; yes: string; no: string }>([
  ["item/commandExecution/requestApproval", { kind: "command", yes: "accept", no: "decline" }],
  ["item/fileChange/requestApproval", { kind: "file change", yes: "accept", no: "decline" }],
  ["execCommandApproval", { kind: "command", yes: "approved", no: "denied" }],          // the older protocol's names
  ["applyPatchApproval", { kind: "file change", yes: "approved", no: "denied" }],
]);
export const APPROVAL_POLICY = "untrusted";    // asks before anything that isn't known to be safe
export const SANDBOX = "workspace-write";      // writes stay inside the project; more needs an approval

const LINE = 300;
const TITLE = 200;
const DETAIL = 4000;

/** A command as Codex sends it (a list of words, or one string), on one line. */
function commandText(command: unknown): string {
  return Array.isArray(command) ? command.map(String).join(" ") : command ? String(command) : "";
}

interface Pending {
  requestId: unknown;          // the server's own id, sent back as it came
  yes: string;
  no: string;
}

export class CodexRun extends ProcessRun {
  readonly agent = "codex";
  readonly binary = "codex";
  private next = 0;
  private calls = new Map<unknown, string>();  // our request id -> method
  private pending = new Map<string, Pending>(); // approval id -> how to answer it
  private changes = new Map<string, string>(); // file change item id -> what it changes
  private prompt = "";
  private thread = "";
  private last = "";                           // its latest message: the answer when the turn ends

  argv(binary: string): string[] {
    return [binary, "app-server"];
  }

  begin(prompt: string): void {
    this.prompt = prompt;
    this.call("initialize", { clientInfo: { name: "terminall", title: "terminALL", version: "1" } });
  }

  private call(method: string, params: Json): void {
    this.next += 1;
    this.calls.set(this.next, method);
    this.send({ jsonrpc: "2.0", id: this.next, method, params });
  }

  handle(m: Json): void {
    const method = m.method;
    if (method && "id" in m) return this.request(m);
    if (method) return this.notification(String(method), obj(m.params));
    if ("id" in m) {
      const call = this.calls.get(m.id) ?? "";
      this.calls.delete(m.id);
      this.response(call, m);
    }
  }

  private response(method: string, m: Json): void {
    if ("error" in m) {
      const why = str(obj(m.error).message) || "unknown error";
      void this.finish(false, "", oneLine(`Codex refused ${method || "a request"}: ${why}`, LINE));
      return;
    }
    const result = obj(m.result);
    if (method === "initialize") {
      this.send({ jsonrpc: "2.0", method: "initialized" });
      this.call("thread/start", { cwd: this.root, approvalPolicy: APPROVAL_POLICY, sandbox: SANDBOX, ...(this.model ? { model: this.model } : {}) });
    } else if (method === "thread/start") {
      this.thread = str(obj(result.thread).id);
      this.onEvent(started(this.thread));
      this.call("turn/start", { threadId: this.thread, input: [{ type: "text", text: this.prompt }], ...(this.effort ? { effort: this.effort } : {}) });
    }
  }

  private request(m: Json): void {
    const params = obj(m.params);
    const known = APPROVALS.get(String(m.method));
    if (!known) {
      // questions, logins and the like have no place in a background run: refuse, don't leave it waiting
      this.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "terminALL doesn't handle this request." } });
      return;
    }
    const aid = String(m.id);
    this.pending.set(aid, { requestId: m.id, yes: known.yes, no: known.no });
    let title: string;
    let detail: string;
    if (known.kind === "command") {
      const command = commandText(params.command);
      [title, detail] = [oneLine(`run ${command}`, TITLE), command];
    } else {
      detail = this.changes.get(str(params.itemId)) || (params.grantRoot ? String(params.grantRoot) : "");
      title = oneLine(detail ? `change files: ${detail}` : "change files", TITLE);
    }
    const reason = params.reason;
    if (reason) detail = detail ? `${detail}\n\nWhy: ${String(reason)}` : `Why: ${String(reason)}`;
    const n = cpLen(detail);
    if (n > DETAIL) detail = cpSlice(detail, 0, DETAIL) + `\n… (${(n - DETAIL).toLocaleString("en-US")} more characters not shown)`;
    this.onEvent(approval(aid, known.kind, title, detail));
  }

  private notification(method: string, p: Json): void {
    const item = obj(p.item);
    if (method === "item/started" && item.type === "commandExecution") {
      this.onEvent(activity(oneLine(`runs ${commandText(item.command)}`, LINE)));
    } else if (method === "item/started" && item.type === "fileChange") {
      const paths = arr(item.changes).filter(isObject).map((c) => (c.path === undefined ? "" : String(c.path)));
      this.changes.set(str(item.id), paths.join(", "));
      this.onEvent(activity(oneLine("edits " + (paths.join(", ") || "files"), LINE)));
    } else if (method === "item/completed" && item.type === "agentMessage" && strip(str(item.text))) {
      this.last = strip(str(item.text));
      this.onEvent(message(this.last));
    } else if (method === "serverRequest/resolved") {
      const aid = String(p.requestId);
      if (this.pending.delete(aid)) this.onEvent(resolved(aid));
    } else if (method === "turn/completed") {
      this.turnCompleted(obj(p.turn));
    }
  }

  private turnCompleted(turn: Json): void {
    const finals = arr(turn.items).map(obj)
      .filter((i) => i.type === "agentMessage" && strip(str(i.text)))
      .map((i) => str(i.text));
    const answer = strip(finals.length ? finals[finals.length - 1] : this.last);
    const status = turn.status;
    const done = status === "completed";
    const error = str(obj(turn.error).message) || (done ? "" : `the turn ${String(status ?? "None")}`);
    void this.finish(done, done ? answer : "", oneLine(error, LINE));
  }

  reply(approvalId: string, allow: boolean): boolean {
    const pending = this.pending.get(approvalId);
    if (!pending) return false;
    this.pending.delete(approvalId);
    this.send({ jsonrpc: "2.0", id: pending.requestId, result: { decision: allow ? pending.yes : pending.no } });
    this.onEvent(resolved(approvalId));
    return true;
  }
}
