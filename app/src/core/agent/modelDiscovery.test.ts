import { describe, expect, it } from "vitest";
import type { LineWire } from "../drivers/rpc";
import { fakeGrok } from "../drivers/grok/fakeGrok";
import { grokWire } from "../drivers/grok/grokWire";
import { discoverClaude, discoverCodex, discoverGrok, parseGrokModels, type ModelQueryHandle } from "./modelDiscovery";

type Msg = { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string } };
const HANG = Symbol("hang");

/** A CLI on the other end of a wire: `answer` gives each request's result, an error, a raw line, or nothing (HANG). */
function scripted(answer: (method: string, params: Record<string, unknown>) => unknown) {
  const sent: Msg[] = [];
  let hear: (line: string) => void = () => undefined;
  let gone: (why: string) => void = () => undefined;
  let closed = 0;
  const wire: LineWire = {
    send: (line) => {
      const m = JSON.parse(line) as Msg;
      sent.push(m);
      if (m.id === undefined || !m.method) return;
      const a = answer(m.method, m.params ?? {});
      if (a === HANG) return;
      queueMicrotask(() => {
        if (typeof a === "string") hear(a);
        else if (a instanceof Error) hear(JSON.stringify({ id: m.id, error: { message: a.message } }));
        else hear(JSON.stringify({ id: m.id, result: a }));
      });
    },
    onLine: (listener) => { hear = listener; },
    onClose: (listener) => { gone = listener; },
    close: () => { closed++; gone(""); },
  };
  return { open: () => wire, sent, closed: () => closed, say: (line: string) => hear(line) };
}

const ran = (stdout: string, code = 0) => async () => ({ code, stdout, stderr: "" });
const methods = (sent: Msg[]) => sent.filter((m) => m.method).map((m) => m.method);

describe("discovering Grok's models", () => {
  const state = { availableModels: [{ modelId: "grok-4", name: "Grok 4" }, { modelId: "grok-code-1", name: "Grok Code" }], currentModelId: "grok-code-1" };

  it("reads them from the agent's initialize answer, with its current model as the default, and closes the agent", async () => {
    const cli = scripted((method) => (method === "initialize" ? { protocolVersion: 1, _meta: { modelState: state } } : {}));
    const models = await discoverGrok({ open: cli.open, cwd: "/drafts", version: "2.2.0" });
    expect(models).toEqual([{ id: "grok-4", label: "Grok 4", isDefault: false }, { id: "grok-code-1", label: "Grok Code", isDefault: true }]);
    expect(cli.sent[0]).toMatchObject({ method: "initialize", params: { protocolVersion: 1 } });
    expect(methods(cli.sent)).toEqual(["initialize"]);                       // no session needed
    expect(cli.closed()).toBe(1);
  });

  it("falls back to a new session's models when initialize has none", async () => {
    const cli = scripted((method) => (method === "session/new" ? { sessionId: "s", models: state } : { protocolVersion: 1 }));
    const models = await discoverGrok({ open: cli.open, cwd: "/drafts", version: "1" });
    expect(models.map((m) => m.id)).toEqual(["grok-4", "grok-code-1"]);
    expect(cli.sent[1]).toMatchObject({ method: "session/new", params: { cwd: "/drafts", mcpServers: [] } });
    expect(cli.closed()).toBe(1);
  });

  it("falls back to the well-formed rows of grok models as the last resort", async () => {
    const cli = scripted(() => ({ protocolVersion: 1 }));
    const table = "Available models:\nMODEL           NAME\ngrok-4        Grok 4\ngrok-code-fast-1  Grok Code Fast (default)\nNot signed in\n"
      + "re-run grok login\nerror: x\n";
    const models = await discoverGrok({ open: cli.open, cwd: "/d", version: "1", runModels: ran(table) });
    expect(models).toEqual([{ id: "grok-4", label: "Grok 4", isDefault: false }, { id: "grok-code-fast-1", label: "Grok Code Fast", isDefault: true }]);
    expect(parseGrokModels("* grok-4  Grok 4\ngrok-3\n").map((m) => m.isDefault)).toEqual([true, false]);   // "*" marks it too
  });

  it("drops malformed entries and lines, and fails when nothing well-formed is left", async () => {
    const odd = { availableModels: [{ name: "no id" }, { modelId: "has space", name: "x" }, "grok-4", { modelId: "grok-3-mini" }] };
    const cli = scripted((method) => (method === "initialize" ? { protocolVersion: 1, _meta: { modelState: odd } } : {}));
    expect(await discoverGrok({ open: cli.open, cwd: "/d", version: "1" })).toEqual([{ id: "grok-3-mini", label: "grok-3-mini", isDefault: false }]);
    const junk = scripted((method) => (method === "initialize" ? "not json at all" : "{\"id\": 2, \"result\": \"a string\"}"));
    queueMicrotask(() => junk.say("{\"id\": 1, \"result\": [1, 2]}"));          // initialize's answer, not an object
    await expect(discoverGrok({ open: junk.open, cwd: "/d", version: "1", runModels: ran("Usage: grok [command]\n") }))
      .rejects.toThrow("Grok listed no models.");
    expect(junk.closed()).toBe(1);
    expect(parseGrokModels("grok-4\n", )).toHaveLength(1);
    expect(parseGrokModels("Error: you need to sign in\nsee grok help\n")).toEqual([]);
  });

  it("gives up on an agent that doesn't answer in time, closes it, and tries grok models", async () => {
    const cli = scripted(() => HANG);
    await expect(discoverGrok({ open: cli.open, cwd: "/d", version: "1", timeout: 0.05 })).rejects.toThrow("within 0.05 seconds");
    expect(cli.closed()).toBe(1);
    const again = scripted(() => HANG);
    const models = await discoverGrok({ open: again.open, cwd: "/d", version: "1", timeout: 0.05, runModels: ran("grok-4\n") });
    expect(models.map((m) => m.id)).toEqual(["grok-4"]);
    expect(again.closed()).toBe(1);
  });

  it("never grants anything the agent asks while it lists its models", async () => {
    const cli = scripted((method) => {
      if (method !== "initialize") return {};
      queueMicrotask(() => cli.say(JSON.stringify({ id: 900, method: "session/request_permission", params: { options: [{ optionId: "yes", kind: "allow_once" }] } })));
      return HANG;
    });
    const run = discoverGrok({ open: cli.open, cwd: "/d", version: "1", timeout: 0.1 });
    await expect(run).rejects.toThrow();
    const reply = cli.sent.find((m) => m.id === 900);
    expect(reply?.error).toBeTruthy();
    expect(reply?.result).toBeUndefined();
  });

  it("speaks JSON-RPC 2.0 to the real wire and stops the process when done", async () => {
    const fake = fakeGrok({ models: state });
    const open = grokWire("/bin/grok", fake.start);
    const models = await discoverGrok({ open: (cwd) => open(cwd, ""), cwd: "/drafts", version: "1" });
    expect(models.map((m) => m.id)).toEqual(["grok-4", "grok-code-1"]);
    expect(fake.started[0]).toMatchObject({ command: "/bin/grok", args: ["--permission-mode", "default", "agent", "stdio"], cwd: "/drafts" });
    expect(fake.received.every((m) => m.jsonrpc === "2.0")).toBe(true);
    expect(fake.killed()).toBe(1);
  });
});

describe("discovering Claude Code's models", () => {
  function sdk(models: () => Promise<unknown>) {
    const seen: { options: Record<string, unknown>; turns: unknown[]; closed: number } = { options: {}, turns: [], closed: 0 };
    const load = async () => (params: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }): ModelQueryHandle => {
      seen.options = params.options;
      void (async () => { for await (const turn of params.prompt) seen.turns.push(turn); })();
      return { supportedModels: models as () => Promise<unknown[]>, close: () => { seen.closed++; } };
    };
    return { load, seen };
  }

  it("asks a query with no tools for its models and closes it without sending a turn", async () => {
    const { load, seen } = sdk(async () => [
      { value: "default", displayName: "Default (recommended)", resolvedModel: "claude-opus-9", description: "" },
      { value: "opus", displayName: "Opus", resolvedModel: "claude-opus-9", description: "", supportedEffortLevels: ["low", "high", "max"] },
      { value: "claude-opus-9", displayName: "Opus 9", resolvedModel: "claude-opus-9", description: "" },
      { value: "sonnet[1m]", displayName: "Sonnet (1M context)", description: "", overflow: true },
    ]);
    const models = await discoverClaude({ load, executable: "/app/claude", env: { HOME: "/h" }, cwd: "/drafts" });
    expect(models).toEqual([                                                 // "default" is what no model argument runs
      { id: "opus", label: "Opus", isDefault: true, efforts: ["low", "high", "max"] },
      { id: "claude-opus-9", label: "Opus 9", isDefault: false }, { id: "sonnet[1m]", label: "Sonnet (1M context)", isDefault: false, older: true },
    ]);
    expect(seen.options).toMatchObject({ tools: [], mcpServers: {}, settingSources: [], persistSession: false, cwd: "/drafts",
      pathToClaudeCodeExecutable: "/app/claude" });
    expect((seen.options.abortController as AbortController).signal.aborted).toBe(true);
    expect(seen.closed).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.turns).toEqual([]);                                          // nothing was ever sent
  });

  it("drops malformed rows and refuses a reply that isn't a list", async () => {
    const odd = sdk(async () => [{ displayName: "no value" }, { value: "bad id!" }, { value: "haiku", displayName: 7 }, null]);
    expect(await discoverClaude({ load: odd.load, executable: "", env: {}, cwd: "/d" })).toEqual([{ id: "haiku", label: "haiku", isDefault: false }]);
    expect(odd.seen.options).not.toHaveProperty("pathToClaudeCodeExecutable");      // the SDK's own executable
    const wrong = sdk(async () => ({ models: [] }));
    await expect(discoverClaude({ load: wrong.load, executable: "", env: {}, cwd: "/d" })).rejects.toThrow("wasn't readable");
    expect(wrong.seen.closed).toBe(1);
    const failing = sdk(async () => { throw new Error("not signed in"); });
    await expect(discoverClaude({ load: failing.load, executable: "", env: {}, cwd: "/d" })).rejects.toThrow("not signed in");
    expect(failing.seen.closed).toBe(1);
  });

  it("gives up after its time limit and closes the query", async () => {
    const { load, seen } = sdk(() => new Promise(() => undefined));
    await expect(discoverClaude({ load, executable: "", env: {}, cwd: "/d", timeout: 0.05 })).rejects.toThrow("Claude Code didn't list its models within");
    expect(seen.closed).toBe(1);
    expect((seen.options.abortController as AbortController).signal.aborted).toBe(true);
  });
});

describe("discovering Codex's models", () => {
  const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, model: id, displayName: id.toUpperCase(), hidden: false, isDefault: false,
    supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "" }, { reasoningEffort: "high", description: "" }], ...extra });

  it("initializes, then follows model/list's cursor through every page, leaving hidden models out", async () => {
    const pages: Record<string, unknown> = {
      "": { data: [row("gpt-7", { isDefault: true }), row("gpt-7-mini")], nextCursor: "p2" },
      p2: { data: [row("gpt-7-hidden", { hidden: true }), row("gpt-6.5")], nextCursor: "p3" },
      p3: { data: [row("gpt-6")], nextCursor: null },
    };
    const cli = scripted((method, params) => (method === "model/list" ? pages[String(params.cursor ?? "")] : { userAgent: "codex" }));
    const models = await discoverCodex({ open: cli.open, cwd: "/drafts", version: "2.2.0" });
    expect(models.map((m) => m.id)).toEqual(["gpt-7", "gpt-7-mini", "gpt-6.5", "gpt-6"]);
    expect(models[0]).toEqual({ id: "gpt-7", label: "GPT-7", isDefault: true, efforts: ["medium", "high"] });
    expect(methods(cli.sent)).toEqual(["initialize", "initialized", "model/list", "model/list", "model/list"]);
    expect(cli.sent.filter((m) => m.method === "model/list").map((m) => m.params))
      .toEqual([{ includeHidden: false }, { includeHidden: false, cursor: "p2" }, { includeHidden: false, cursor: "p3" }]);
    expect(cli.closed()).toBe(1);
  });

  it("stops at a cursor it has already followed", async () => {
    const cli = scripted((method) => (method === "model/list" ? { data: [row("gpt-7")], nextCursor: "same" } : {}));
    expect((await discoverCodex({ open: cli.open, cwd: "/d", version: "1" })).map((m) => m.id)).toEqual(["gpt-7"]);
    expect(methods(cli.sent).filter((m) => m === "model/list")).toHaveLength(2);
  });

  it("refuses a malformed or failed reply, and closes the server", async () => {
    const odd = scripted((method) => (method === "model/list" ? { models: [] } : {}));
    await expect(discoverCodex({ open: odd.open, cwd: "/d", version: "1" })).rejects.toThrow("wasn't readable");
    expect(odd.closed()).toBe(1);
    const empty = scripted((method) => (method === "model/list" ? { data: [{ id: 7 }, { displayName: "no id" }], nextCursor: null } : {}));
    await expect(discoverCodex({ open: empty.open, cwd: "/d", version: "1" })).rejects.toThrow("Codex listed no models.");
    const refused = scripted((method) => (method === "model/list" ? new Error("not signed in") : {}));
    await expect(discoverCodex({ open: refused.open, cwd: "/d", version: "1" })).rejects.toThrow("not signed in");
    expect(refused.closed()).toBe(1);
  });

  it("gives up on a server that doesn't answer in time, and closes it", async () => {
    const cli = scripted((method) => (method === "model/list" ? HANG : {}));
    await expect(discoverCodex({ open: cli.open, cwd: "/d", version: "1", timeout: 0.05 })).rejects.toThrow("Codex didn't list its models within 0.05 seconds.");
    expect(cli.closed()).toBe(1);
  });
});
