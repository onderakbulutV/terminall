// Grok through its agent (`grok agent stdio`, the Agent Client Protocol): one session per chat, one prompt per
// message (your next message waits for the one before it). Grok asks before each step: each request becomes a
// permission card, answered by you. terminALL offers it no files or terminals of its own, so Grok uses its own.
import { randomUUID } from "node:crypto";
import type { AgentDriver, DriverFactory, DriverHost, DriverStart, TurnStatus } from "@shared/agentHost";
import { problemText } from "@shared/problems";
import { needsSignIn, signInMessage } from "@shared/agentAccounts";
import { saysLimit } from "../../agent/planLimit";
import { authFailure, SignInRequired } from "../../agent/accounts";
import { RpcConnection, type RpcHandlers } from "../rpc";
import { GrokReader } from "./grokReader";
import type { OpenWire } from "./grokWire";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The protocol version terminALL speaks. */
export const ACP_VERSION = 1;

const CANCELLED = { outcome: { outcome: "cancelled" } };

type Answer = "allow" | "deny" | "cancel";

/** Why a turn ended other than done, by its stop reason. */
const STOPPED: Record<string, string> = {
  max_tokens: "Grok reached its token limit.",
  max_turn_requests: "Grok reached its limit of steps for one message.",
  refusal: "Grok refused to go on.",
};

class GrokEngine implements AgentDriver {
  private readonly queue: string[] = [];
  private readonly reader: GrokReader;
  /** Permission requests waiting for you, by their card's id. */
  private readonly pending = new Map<string, (answer: Answer) => void>();
  private session = "";
  private busy = false;
  private closed = false;
  /** Its process went away. */
  private gone = false;
  /** It joined the agent (before that, an agent that stops is the start failing, not the chat ending). */
  private live = false;
  private rpc!: RpcConnection;

  constructor(private readonly host: DriverHost) {
    this.reader = new GrokReader((e) => host.emit(e), host.root);
  }

  handlers(): RpcHandlers {
    return {
      // what Grok tells while it loads a session is its history, which the chat already shows
      notification: (method, params) => { if (method === "session/update" && this.live) this.reader.take(obj(params).update); },
      request: (method, params) => this.asked(method, params),
      closed: (why) => this.stopped(why),
    };
  }

  /** Joins the agent and starts the chat's session. */
  async begin(rpc: RpcConnection, start: DriverStart, version: string): Promise<void> {
    this.rpc = rpc;
    const hello = obj(await rpc.request("initialize", {
      protocolVersion: ACP_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "terminall", title: "terminALL", version },
    }));
    if (typeof hello.protocolVersion === "number" && hello.protocolVersion !== ACP_VERSION) {
      throw new Error(`This Grok speaks version ${hello.protocolVersion} of its protocol, and terminALL speaks ${ACP_VERSION}.`);
    }
    if (start.resume && obj(hello.agentCapabilities).loadSession !== true) {
      throw new Error("This Grok can't pick up an earlier session. Update it with `grok update`, or start a new chat.");
    }
    const at = { cwd: start.cwd, mcpServers: [], _meta: { yoloMode: false } };        // it asks before its steps
    const reply = obj(await (start.resume ? rpc.request("session/load", { ...at, sessionId: start.resume }) : rpc.request("session/new", at)));
    this.session = start.resume || str(reply.sessionId);
    if (!this.session) throw new Error("Grok didn't open a session.");
    const model = start.model || str(obj(reply.models).currentModelId);
    this.host.emit({ type: "session", sessionId: this.session, ...(model ? { model } : {}) });
    this.live = true;
  }

  send(text: string): void {
    this.queue.push(text);
    this.next();
  }

  answer(permissionId: string, allow: boolean): void {
    this.decide(permissionId, allow);
  }

  async interrupt(): Promise<void> {
    this.queue.length = 0;
    this.withdraw();
    if (this.busy) this.rpc.notify("session/cancel", { sessionId: this.session });
  }

  close(): void {
    this.closed = true;
    this.queue.length = 0;
    this.withdraw();
    this.rpc.close();
  }

  /** Answers every open permission request as cancelled. */
  private withdraw(): void {
    for (const id of [...this.pending.keys()]) this.decide(id, false, "cancel");
  }

  private decide(permissionId: string, allow: boolean, answer: Answer = allow ? "allow" : "deny"): void {
    const reply = this.pending.get(permissionId);
    if (!reply) return;
    this.pending.delete(permissionId);
    this.host.emit({ type: "permission.answered", id: permissionId, allowed: allow });
    reply(answer);
  }

  /** Sends the next message, once the one before it is over. */
  private next(): void {
    if (this.busy || this.closed || this.gone) return;
    const text = this.queue.shift();
    if (text === undefined) return;
    this.busy = true;
    this.rpc.request("session/prompt", { sessionId: this.session, prompt: [{ type: "text", text }] }).then(
      (reply) => {
        const reason = str(obj(reply).stopReason);
        const status: TurnStatus = reason === "end_turn" ? "completed" : reason === "cancelled" ? "interrupted" : "failed";
        const error = status === "interrupted" ? "The turn was interrupted." : STOPPED[reason] ?? "Grok stopped with an error.";
        if (status === "failed") this.host.emit({ type: "note", text: error, tone: "error" });
        this.turnOver(status, error);
      },
      (e: unknown) => {
        if (this.gone || this.closed) return;           // its end is told once, by stopped()
        if (authFailure(e)) {
          const error = signInMessage("grok");
          this.host.emit({ type: "note", text: error, tone: "error", signIn: "grok" });
          return this.turnOver("failed", error, true);
        }
        const error = `Grok couldn't take that: ${problemText(e)}`;
        this.host.emit({ type: "note", text: error, tone: "error" });
        this.turnOver("failed", error);
      },
    );
  }

  private turnOver(status: TurnStatus, error: string, signIn = false): void {
    const answer = this.reader.finish();
    this.busy = false;
    if (!this.queue.length) {
      this.host.emit({ type: "turn.done", status, ...(status === "completed" ? { answer: answer.trim() } : { error }),
        ...(signIn ? { signIn: "grok" as const } : status === "failed" && saysLimit(error) ? { limited: true as const } : {}) });
    }
    this.next();
  }

  /** Grok asks something: its permission requests go to you; it was told terminALL offers nothing else. */
  private asked(method: string, params: unknown): Promise<unknown> {
    if (method !== "session/request_permission") return Promise.reject(new Error("terminALL can't answer that."));
    const p = obj(params);
    const options = Array.isArray(p.options) ? p.options.map(obj) : [];
    // only ever this once: an "always" answer would let Grok skip asking next time
    const option = (kind: string) => str(options.find((o) => o.kind === kind)?.optionId);
    const choice = { allow: option("allow_once"), deny: option("reject_once") };
    this.reader.finish();
    const asked = this.reader.asked(p.toolCall);
    if (!choice.allow) {                       // it can't be allowed only this once: declined, and said so
      this.host.emit({ type: "note", text: `Grok offered no way to allow “${asked.summary}” only once, so it was declined.`,
        tone: "error" });
      return Promise.resolve(choice.deny ? { outcome: { outcome: "selected", optionId: choice.deny } } : CANCELLED);
    }
    const id = randomUUID();
    return new Promise((reply) => {
      this.pending.set(id, (answer) => {
        const optionId = answer === "cancel" ? "" : choice[answer];
        reply(optionId ? { outcome: { outcome: "selected", optionId } } : CANCELLED);
      });
      this.host.emit({ type: "permission", id, ...asked });
    });
  }

  private stopped(why: string): void {
    this.gone = true;
    if (!this.live) return;
    this.withdraw();
    this.reader.finish();
    if (this.closed) { /* closed by terminALL: nothing to tell */ }
    else if (needsSignIn(why)) this.host.emit({ type: "note", text: signInMessage("grok"), tone: "error", signIn: "grok" });
    else this.host.emit({ type: "note", text: why ? `Grok stopped: ${why}` : "Grok stopped.", tone: "error" });
    this.host.emit({ type: "ended" });
  }
}

/** Starts Grok chats in the folder, each with an agent of its own (`version`: the app's, told to Grok). */
export function grokEngine(openWire: OpenWire, version = "0"): DriverFactory {
  return async (start, host) => {
    const engine = new GrokEngine(host);
    const rpc = new RpcConnection(openWire(start.cwd, start.model ?? ""), engine.handlers(), "Grok");
    try {
      await engine.begin(rpc, start, version);
    } catch (e) {
      rpc.close();
      throw authFailure(e) ? new SignInRequired("grok") : e;
    }
    return engine;
  };
}
