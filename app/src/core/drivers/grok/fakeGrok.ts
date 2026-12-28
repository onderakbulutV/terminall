// A stand-in for `grok agent stdio` in tests: a process with pipes that speaks the Agent Client Protocol, refuses
// lines that aren't JSON-RPC 2.0, and answers each prompt with a reply in two pieces. A prompt that starts with "run"
// asks to run a command first, "edit" asks to change a file, "read" asks terminALL for a file, "wait" waits until it is cancelled, and "crash" makes
// the process die half-way.
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import type { StartProcess } from "./grokWire";

type Message = { jsonrpc?: string; id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> };

const OPTIONS = [
  { optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "no", name: "Reject", kind: "reject_once" }, { optionId: "never", name: "Always reject", kind: "reject_always" },
];

/** loads: it can pick up an earlier session; models: the model state its initialize answer carries (ACP's _meta.modelState), when given. */
export function fakeGrok(options: { version?: number; loads?: boolean; models?: { availableModels: unknown[]; currentModelId?: string } } = {}) {
  const started: { command: string; args: string[]; cwd: string }[] = [];
  const received: Message[] = [];
  const answers = new Map<number, (m: Message) => void>();
  let killed = 0;
  let next = 100;

  const start: StartProcess = (command, args, cwd) => {
    started.push({ command, args, cwd });
    const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr, pid: 4242, exitCode: null as number | null,
      signalCode: null as string | null }) as unknown as ChildProcess & { exitCode: number | null; signalCode: string | null };
    let cancelled: () => void = () => undefined;
    const exit = (code: number | null, signal: string | null) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      Object.assign(child, { exitCode: code, signalCode: signal });
      setImmediate(() => child.emit("exit", code, signal));
    };
    (child as { kill: () => boolean }).kill = () => { killed++; exit(null, "SIGTERM"); return true; };

    const say = (m: Record<string, unknown>) => { if (child.exitCode === null && child.signalCode === null) stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"); };
    const update = (sessionId: string, u: Record<string, unknown>) => say({ method: "session/update", params: { sessionId, update: u } });
    const ask = (params: Record<string, unknown>) =>
      new Promise<Message>((resolve) => { const id = next++; answers.set(id, resolve); say({ id, method: "session/request_permission", params }); });

    async function prompt(id: number, sessionId: string, text: string): Promise<void> {
      const done = (stopReason: string) => say({ id, result: { stopReason } });
      if (text.startsWith("wait")) {
        update(sessionId, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "thinking" } });
        await new Promise<void>((resolve) => { cancelled = resolve; });
        return done("cancelled");
      }
      if (text.startsWith("crash")) {
        update(sessionId, { sessionUpdate: "agent_message_chunk", messageId: "m-crash", content: { type: "text", text: "starting" } });
        stderr.write("panic: out of cheese\n");
        setTimeout(() => exit(1, null), 5);
        return;
      }
      if (text.startsWith("read")) {
        const id = next++;
        await new Promise<Message>((resolve) => { answers.set(id, resolve); say({ id, method: "fs/read_text_file", params: { sessionId, path: `${cwd}/a.txt` } }); });
      }
      if (text.startsWith("run") || text.startsWith("edit")) {
        update(sessionId, { sessionUpdate: "agent_message_chunk", messageId: "m-0", content: { type: "text", text: "Let me check." } });
        const call = text.startsWith("run")
          ? { toolCallId: "t1", title: "Run npm test", kind: "execute", status: "pending", rawInput: { command: "npm test" } }
          : { toolCallId: "t1", title: "Write notes.md", kind: "edit", status: "pending",
            locations: [{ path: `${cwd}/notes.md` }], content: [{ type: "diff", path: `${cwd}/notes.md`, oldText: null, newText: "hello" }] };
        update(sessionId, { sessionUpdate: "tool_call", ...call });
        // "run always …": a Grok that offers no way to allow it just once
        const offered = text.startsWith("run always") ? OPTIONS.filter((o) => o.kind !== "allow_once") : OPTIONS;
        const answer = await ask({ sessionId, toolCall: { toolCallId: "t1" }, options: offered });
        const outcome = (answer.result?.outcome ?? {}) as { outcome?: string; optionId?: string };
        if (outcome.outcome === "cancelled") return done("cancelled");
        const ok = outcome.optionId === "yes";
        update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: ok ? "completed" : "failed",
          content: [{ type: "content", content: { type: "text", text: ok ? "passed" : "You said no." } }] });
      }
      update(sessionId, { sessionUpdate: "plan", entries: [{ content: "Answer", priority: "high", status: "completed" }] });
      update(sessionId, { sessionUpdate: "agent_message_chunk", messageId: `m-${text}`, content: { type: "text", text: "grok: " } });
      update(sessionId, { sessionUpdate: "agent_message_chunk", messageId: `m-${text}`, content: { type: "text", text } });
      done("end_turn");
    }

    const reply = (m: Message): Record<string, unknown> | null => {
      const p = m.params ?? {};
      switch (m.method) {
        case "initialize": return { protocolVersion: options.version ?? 1, agentCapabilities: { loadSession: options.loads ?? false }, authMethods: [],
          ...(options.models ? { _meta: { modelState: options.models } } : {}) };
        case "session/new": return { sessionId: "gs-1" };
        case "session/load":                                  // it tells the session's history first
          update(String(p.sessionId), { sessionUpdate: "agent_message_chunk", messageId: "m-old", content: { type: "text", text: "earlier" } });
          return {};
        case "session/prompt": {
          const text = (p.prompt as { text: string }[])[0].text;
          void prompt(m.id!, String(p.sessionId), text);
          return null;
        }
        default: return {};
      }
    };

    createInterface({ input: stdin }).on("line", (line) => {
      const m = JSON.parse(line) as Message;
      received.push(m);
      if (m.jsonrpc !== "2.0") { say({ id: m.id ?? null, error: { code: -32600, message: "Not JSON-RPC 2.0." } }); return; }
      if (!m.method) { answers.get(m.id!)?.(m); answers.delete(m.id!); return; }
      if (m.method === "session/cancel") { cancelled(); return; }
      if (m.id === undefined) return;
      const result = reply(m);
      if (result) say({ id: m.id, result });
    });
    return child;
  };

  return { start, started, received, killed: () => killed };
}
