// General Agent Chat in the main process: passes the window's calls to the dashboard's thread (where the chat and
// the agents run), and answers that thread when it types a task card into one of the app's terminals or reads its
// screen. Only the app's own page may call, and only the app's own terminals are written to.
import { dirname, join } from "node:path";
import { ipcMain } from "electron";
import { AgentChannel } from "@shared/agent";
import type { AgentSettings } from "../core/config/agentSettings";
import type { TerminalOp } from "../core/agent/agentWorld";
import type { FromDashboard, ToDashboard } from "../core/workerProtocol";

const SHUTDOWN_WAIT_MS = 12_000;      // closing waits this long at most for background runs to end

export interface AgentIpcDeps {
  dashboard: { listen(listener: (m: FromDashboard) => void): void; post(m: ToDashboard): void; readonly running: boolean };
  /** The app's terminals: whether one is open, writing to it, and what each one shows now. */
  terminals: { isOpen(id: string): boolean; write(id: string, data: string): void };
  screens: () => Record<string, string>;
}

export interface AgentIpc {
  setSettings(settings: AgentSettings): void;
  /** Stops every background run (terminALL is closing); resolves once they ended, or after a while. */
  shutdown(): Promise<void>;
}

/** Where General Agent Chat keeps its cards and your agent types: next to the window's settings file. */
export function agentPaths(windowSettings: string): { inboxPath: string; typesPath: string } {
  const folder = dirname(windowSettings);
  return { inboxPath: join(folder, "agent-inbox.json"), typesPath: join(folder, "agent-types.json") };
}

/** What one terminal request answers: a write, whether the terminal was open; a screen, its text (null: closed). */
function answer(op: TerminalOp, deps: AgentIpcDeps): unknown {
  if (op.kind === "screen") return deps.screens()[op.terminal] ?? null;
  if (!deps.terminals.isOpen(op.terminal)) return false;
  deps.terminals.write(op.terminal, op.data);
  return true;
}

export function registerAgentIpc(deps: AgentIpcDeps, isOwnPage: (url: string) => boolean): AgentIpc {
  let next = 1;
  const waiting = new Map<number, (reply: unknown) => void>();
  const ended: (() => void)[] = [];
  deps.dashboard.listen((m) => {
    if (m.type === "terminal") deps.dashboard.post({ type: "terminalReply", id: m.id, result: answer(m.op, deps) });
    else if (m.type === "agentReply") {
      waiting.get(m.id)?.(m.reply);
      waiting.delete(m.id);
    } else if (m.type === "shutdownDone") ended.splice(0).forEach((done) => done());
  });
  ipcMain.handle(AgentChannel.action, (event, kind: unknown, args: unknown) => {
    if (!isOwnPage(event.senderFrame?.url ?? "") || typeof kind !== "string") {
      return { error: "General Agent Chat only takes calls from terminALL's own window." };
    }
    const id = next++;
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      deps.dashboard.post({ type: "agent", id, kind, args });
    });
  });
  return {
    setSettings: (settings) => deps.dashboard.post({ type: "agentSettings", settings }),
    shutdown: () => new Promise<void>((resolve) => {
      if (!deps.dashboard.running) return resolve();         // no thread: no runs to wait for
      const timer = setTimeout(resolve, SHUTDOWN_WAIT_MS);
      ended.push(() => {
        clearTimeout(timer);
        resolve();
      });
      deps.dashboard.post({ type: "shutdown" });
    }),
  };
}
