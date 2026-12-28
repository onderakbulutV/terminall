// The line wire to `grok agent stdio`: Grok's agent speaks the Agent Client Protocol, JSON-RPC 2.0 with one message
// per line each way. It runs in Grok's asking mode whatever the user's Grok settings say (they may let everything
// through in its own window): here each step is asked in terminALL. The user's own allow and deny rules still count.
import type { ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { LineWire } from "../rpc";
import { firstLine } from "../toolText";

/** Opens a wire to a new Grok agent in `cwd`, with `model` ("" its own default). */
export type OpenWire = (cwd: string, model: string) => LineWire;

/** Starts a process with its input and output as pipes. */
export type StartProcess = (command: string, args: string[], cwd: string) => ChildProcess;

/** The arguments Grok's agent runs with. */
export const grokArgs = (model: string): string[] => ["--permission-mode", "default", "agent", ...(model ? ["--model", model] : []), "stdio"];

/** A message as JSON-RPC 2.0 wants it: marked with its version. */
const versioned = (line: string): string => (line.startsWith("{") ? `{"jsonrpc":"2.0",${line.slice(1)}` : line);

/** A wire to `grok agent stdio` run from `executable` in `cwd`. */
export function grokWire(executable: string, start: StartProcess): OpenWire {
  return (cwd, model) => {
    const child = start(executable, grokArgs(model), cwd);
    const { stdin, stdout, stderr } = child;
    if (!stdin || !stdout || !stderr) throw new Error("Grok has no pipes to talk through.");
    let said = "";
    stderr.on("data", (d: Buffer) => { said = (said + d.toString()).slice(-400); });
    stdin.on("error", () => undefined);           // a write after it went away; its exit says so
    const lines = createInterface({ input: stdout });
    return {
      send: (line) => { if (stdin.writable) stdin.write(versioned(line) + "\n"); },
      onLine: (listener) => { lines.on("line", listener); },
      onClose: (listener) => {
        child.on("error", (e) => listener(e.message));
        child.on("exit", () => listener(firstLine(said.trim().split("\n").at(-1) ?? "")));
      },
      close: () => { if (child.exitCode === null && child.signalCode === null) child.kill(); },
    };
  };
}
