// Codex through its server (`codex app-server`): one thread per chat, one turn per message (your next message waits
// for the turn before it). Codex works in its sandbox, where it can't reach the network, and asks before it runs a
// command or changes a file: each request becomes a permission card in the chat, answered by you.
import { above, repoRoot } from "../projectCommands";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import type { Action, AgentDriver, DriverFactory, DriverHost, DriverStart, TurnStatus } from "@shared/agentHost";
import { firstLine } from "../toolText";
import { CodexReader, commandText } from "./codexReader";
import { RpcConnection, type LineWire, type RpcHandlers } from "../rpc";
import { problemText } from "@shared/problems";
import { needsSignIn, signInMessage } from "@shared/agentAccounts";
import { limitReached } from "../../agent/planLimit";
import { authFailure, SignInRequired } from "../../agent/accounts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const SANDBOX_NOTE = "Codex asks before it runs a command or changes a file here, and can't reach the network.";

/** How a chat's thread is set up: the sandbox, and every step asked first. */
/** What Codex asks comes to terminALL, never to Codex's own reviewer: that one would push by itself when a goal says so. */
const THREAD = { approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "workspace-write" } as const;

/** Opens a wire to a new Codex server in `cwd`. */
export type OpenWire = (cwd: string) => LineWire;

class CodexEngine implements AgentDriver {
  private readonly queue: string[] = [];
  private readonly reader: CodexReader;
  /** Approval requests waiting for you, by their card's id. */
  private readonly pending = new Map<string, { request: string | number; decide: (decision: string) => void }>();
  private thread = "";
  /** The turn running now ("" until Codex names it), or null when none runs. */
  private turn: string | null = null;
  private closed = false;
  private effort = "";
  /** The turn's latest complete reply: its answer when it ends. */
  private last = "";
  /** It joined the server (before that, a server that stops is the start failing, not the chat ending). */
  private live = false;
  private rpc!: RpcConnection;

  constructor(private readonly host: DriverHost) {
    this.reader = new CodexReader((e) => {
      if (e.type === "reply" && !e.live && e.text.trim()) this.last = e.text;
      host.emit(e);
    }, host.root);
  }

  /** What the connection hears, for the engine to handle. */
  handlers(): RpcHandlers {
    return {
      notification: (method, params) => this.heard(method, params),
      request: (method, params, id) => this.asked(method, params, id),
      closed: (why) => this.stopped(why),
    };
  }

  /** Joins the server: introduces the app, then starts the chat's thread or picks it up again. */
  async begin(rpc: RpcConnection, start: DriverStart, version: string): Promise<void> {
    this.rpc = rpc;
    this.effort = start.effort ?? "";
    await rpc.request("initialize", { clientInfo: { name: "terminall", title: "terminALL", version }, capabilities: { experimentalApi: false, requestAttestation: false } });
    rpc.notify("initialized");
    const options = { cwd: start.cwd, ...THREAD, 
      // one that works without you asks only for what its sandbox keeps from it
      ...(start.fence ? { approvalPolicy: "on-request" as const } : {}), ...(start.readOnly ? { sandbox: "read-only" as const } : {}),
      ...(start.model ? { model: start.model } : {}),
      // starting here would mark the project as trusted in Codex's own settings, and run what its .codex folder says
      ...(start.withoutProject ? { config: { projects: Object.fromEntries([...above(start.cwd), ...above(repoRoot(start.cwd))].map((p) => [p, { trust_level: "untrusted" }])) } } : {}) };
    const reply = obj(start.resume ? await rpc.request("thread/resume", { threadId: start.resume, ...options }) : await rpc.request("thread/start", options));
    this.thread = str(obj(reply.thread).id);
    this.host.emit({ type: "session", sessionId: this.thread, model: str(reply.model) });
    this.live = true;
  }

  send(text: string): void {
    this.queue.push(text);
    this.next();
  }

  /** turn/steer: the words join the turn under way (Codex refuses them for another turn, or one that can't take them). */
  async steer(text: string): Promise<boolean> {
    if (!this.turn) return false;
    try {
      await this.rpc.request("turn/steer", { threadId: this.thread, expectedTurnId: this.turn,
        input: [{ type: "text", text, text_elements: [] }] });
      return true;
    } catch {
      return false;
    }
  }

  answer(permissionId: string, allow: boolean, why = ""): void {
    this.decide(permissionId, allow, allow ? "accept" : "decline");
    if (!allow && why) void this.steer(why);              // Codex takes no reason with the answer itself
  }

  async interrupt(): Promise<void> {
    this.queue.length = 0;
    for (const id of [...this.pending.keys()]) this.decide(id, false, "cancel");
    if (this.turn) await this.rpc.request("turn/interrupt", { threadId: this.thread, turnId: this.turn }).catch(() => undefined);
  }

  close(): void {
    this.closed = true;
    this.queue.length = 0;
    for (const id of [...this.pending.keys()]) this.decide(id, false, "cancel");
    this.rpc.close();
  }

  private decide(permissionId: string, allow: boolean, decision: string): void {
    const waiting = this.pending.get(permissionId);
    if (!waiting) return;
    this.pending.delete(permissionId);
    this.host.emit({ type: "permission.answered", id: permissionId, allowed: allow });
    waiting.decide(decision);
  }

  /** Starts the next message's turn, once the one before it is over. */
  private next(): void {
    if (this.turn !== null || this.closed) return;
    const text = this.queue.shift();
    if (text === undefined) return;
    this.turn = "";
    this.last = "";
    this.reader.signedOut = this.reader.limited = false;
    this.rpc.request("turn/start", { threadId: this.thread, input: [{ type: "text", text, text_elements: [] }], ...(this.effort ? { effort: this.effort } : {}) }).then(
      (reply) => { if (this.turn === "") this.turn = str(obj(obj(reply).turn).id); },
      (e: unknown) => {
        if (authFailure(e)) return this.signedOut();
        const error = `Codex couldn't take that: ${problemText(e)}`;
        this.host.emit({ type: "note", text: error, tone: "error" });
        this.reader.limited ||= limitReached(e);
        this.turnOver("failed", error);
      },
    );
  }

  private turnOver(status: TurnStatus, error = "", signIn = false): void {
    this.turn = null;
    if (!this.queue.length) {
      this.host.emit({ type: "turn.done", status, ...(status === "completed" ? { answer: this.last.trim() } : { error }),
        ...(signIn ? { signIn: "codex" as const } : status === "failed" && this.reader.limited ? { limited: true as const } : {}) });
    }
    this.next();
  }

  /** The turn failed because Codex's sign-in is needed: said in safe words, never Codex's own. */
  private signedOut(): void {
    const error = signInMessage("codex");
    this.host.emit({ type: "note", text: error, tone: "error", signIn: "codex" });
    this.turnOver("failed", error, true);
  }

  private heard(method: string, params: unknown): void {
    const p = obj(params);
    if (method === "turn/completed") {
      const turn = obj(p.turn);
      const status: TurnStatus = turn.status === "completed" ? "completed" : turn.status === "interrupted" ? "interrupted" : "failed";
      if (status === "failed" && (this.reader.signedOut || authFailure(turn.error))) return this.signedOut();
      const error = str(obj(turn.error).message) || (status === "interrupted" ? "The turn was interrupted." : "Codex stopped with an error.");
      if (status === "failed") this.host.emit({ type: "note", text: error, tone: "error" });
      this.reader.limited ||= limitReached(turn.error);
      this.turnOver(status, error);
      return;
    }
    if (method === "turn/started") {                            // it may come before turn/start's answer
      if (this.turn === "") this.turn = str(obj(p.turn).id);
      return;
    }
    if (method === "serverRequest/resolved") {                  // Codex withdrew a request (the turn was stopped)
      for (const [id, waiting] of this.pending) if (waiting.request === p.requestId) this.decide(id, false, "cancel");
      return;
    }
    this.reader.take(method, params);
  }

  /** Codex asks something: its approvals go to you; what the chat can't show is declined. */
  private asked(method: string, params: unknown, request: string | number): Promise<unknown> {
    const p = obj(params);
    const why = str(p.reason) ? `\n\nWhy: ${str(p.reason)}` : "";
    const reason = str(p.reason) ? { reason: str(p.reason) } : {};
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const command = commandText(Array.isArray(p.command) ? p.command.map(String).join(" ") : str(p.command));
        return this.ask(request, "Command", firstLine(command), `${command}${why}`, { kind: "command", command, ...reason,
          ...(str(p.cwd) ? { cwd: str(p.cwd) } : {}) })
          .then((decision) => ({ decision }));
      }
      case "item/fileChange/requestApproval": {
        const change = this.reader.fileChange(str(p.itemId));
        const paths = change.paths.length ? change.paths : str(p.grantRoot) ? [str(p.grantRoot)] : [];
        return this.ask(request, "Edit", change.summary, `${change.detail}${why}`, { kind: "files", paths, ...reason })
          .then((decision) => ({ decision }));
      }
      case "item/permissions/requestApproval": return Promise.resolve({ permissions: {}, scope: "turn" });
      case "item/tool/requestUserInput": return Promise.resolve({ answers: {} });
      case "mcpServer/elicitation/request": return Promise.resolve({ action: "decline", content: null, _meta: null });
      case "execCommandApproval": case "applyPatchApproval": return Promise.resolve({ decision: "abort" });
      default: return Promise.reject(new Error("terminALL's chat can't answer that."));
    }
  }

  private ask(request: string | number, tool: string, summary: string, detail: string, action: Action): Promise<string> {
    const id = randomUUID();
    return new Promise((decide) => {
      this.pending.set(id, { request, decide });
      this.host.emit({ type: "permission", id, tool, summary, detail, action });
    });
  }

  private stopped(why: string): void {
    if (!this.live) return;
    for (const id of [...this.pending.keys()]) this.decide(id, false, "cancel");
    if (this.closed) { /* closed by terminALL: nothing to tell */ }
    else if (needsSignIn(why)) this.host.emit({ type: "note", text: signInMessage("codex"), tone: "error", signIn: "codex" });
    else this.host.emit({ type: "note", text: why ? `Codex stopped: ${why}` : "Codex stopped.", tone: "error" });
    this.host.emit({ type: "ended" });
  }
}

/** Starts Codex chats in the folder, each with a server of its own (`version`: the app's, told to Codex). */
export function codexEngine(openWire: OpenWire, version = "0"): DriverFactory {
  return async (start, host) => {
    const engine = new CodexEngine(host);
    const rpc = new RpcConnection(openWire(start.cwd), engine.handlers());
    try {
      await engine.begin(rpc, start, version);
    } catch (e) {
      rpc.close();
      throw authFailure(e) ? new SignInRequired("codex") : e;
    }
    if (!start.resume) host.emit({ type: "note", text: SANDBOX_NOTE, tone: "info" });
    return engine;
  };
}

/** Starts a process with its input and output as pipes. */
export type StartProcess = (command: string, args: string[], cwd: string) => ChildProcess;

const startProcess: StartProcess = (command, args, cwd) => spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });

/** A wire to `codex app-server` run from `executable` in `cwd`: a line each way per message. */
export function serverWire(executable: string, start: StartProcess = startProcess): OpenWire {
  return (cwd) => {
    const child = start(executable, ["app-server"], cwd);
    const { stdin, stdout, stderr } = child;
    if (!stdin || !stdout || !stderr) throw new Error("Codex's server has no pipes to talk through.");
    let said = "";
    stderr.on("data", (d: Buffer) => { said = (said + d.toString()).slice(-400); });
    const lines = createInterface({ input: stdout });
    return {
      send: (line) => { if (stdin.writable) stdin.write(line + "\n"); },
      onLine: (listener) => { lines.on("line", listener); },
      onClose: (listener) => {
        child.on("error", (e) => listener(e.message));
        child.on("exit", () => listener(firstLine(said.trim().split("\n").at(-1) ?? "")));
      },
      close: () => { if (child.exitCode === null) child.kill(); },
    };
  };
}
