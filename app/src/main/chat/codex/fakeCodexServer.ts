// A stand-in for Codex's server in tests: it speaks the same lines, answers each message with a turn, and asks to run
// a command first when the message starts with "run".
import type { LineWire } from "./rpc";

type Message = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> };

export function fakeCodexServer() {
  const requests: Message[] = [];
  const folders: string[] = [];
  let hear: (line: string) => void = () => undefined;
  let gone: (why: string) => void = () => undefined;
  const answers = new Map<number, (m: Message) => void>();
  let next = 100;
  const say = (m: Message) => queueMicrotask(() => hear(JSON.stringify(m)));
  const ask = (method: string, params: Record<string, unknown>) =>
    new Promise<Message>((resolve) => { const id = next++; answers.set(id, resolve); say({ id, method, params }); });

  async function turn(threadId: string, text: string): Promise<void> {
    const note = (method: string, params: Record<string, unknown>) => say({ method, params: { threadId, turnId: `t-${text}`, ...params } });
    if (text.startsWith("run")) {
      const command = { id: "x1", type: "commandExecution", command: "/bin/zsh -lc 'npm test'", status: "inProgress" };
      note("item/started", { item: command });
      const answer = await ask("item/commandExecution/requestApproval", { threadId, itemId: "x1", command: command.command, reason: "It runs the tests." });
      const ok = answer.result?.decision === "accept";
      note("item/completed", { item: { ...command, status: ok ? "completed" : "declined", exitCode: ok ? 0 : null, aggregatedOutput: ok ? "passed" : "" } });
    }
    note("item/started", { item: { id: `m-${text}`, type: "agentMessage", text: "" } });
    note("item/agentMessage/delta", { itemId: `m-${text}`, delta: "codex: " });
    note("item/completed", { item: { id: `m-${text}`, type: "agentMessage", text: `codex: ${text}` } });
    note("turn/completed", { turn: { id: `t-${text}`, status: "completed" } });
  }

  const reply = (m: Message): Record<string, unknown> => {
    const p = m.params ?? {};
    switch (m.method) {
      case "thread/start": return { thread: { id: "th-1" }, model: "gpt-5.5" };
      case "thread/resume": return { thread: { id: p.threadId }, model: "gpt-5.5" };
      case "turn/start": {
        const input = (p.input as { text: string }[])[0].text;
        queueMicrotask(() => void turn(String(p.threadId), input));
        return { turn: { id: `t-${input}` } };
      }
      default: return {};
    }
  };

  const wire: LineWire = {
    send: (line) => {
      const m = JSON.parse(line) as Message;
      if (!m.method) { answers.get(m.id!)?.(m); answers.delete(m.id!); return; }
      requests.push(m);
      if (m.id !== undefined) say({ id: m.id, result: reply(m) });
    },
    onLine: (listener) => { hear = listener; },
    onClose: (listener) => { gone = listener; },
    close: () => gone(""),
  };
  return { open: (cwd: string) => { folders.push(cwd); return wire; }, requests, folders, crash: (why: string) => gone(why) };
}
