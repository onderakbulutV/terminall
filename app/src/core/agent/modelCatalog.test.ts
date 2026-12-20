import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentModel, ModelProvider } from "@shared/agentModels";
import { cliSources, ModelCatalog, type CliIdentity } from "./modelCatalog";
import { listed } from "./modelTesting";

/** A catalog over made-up CLIs: each discovery is answered by hand (`answer`), and the time is set by the test. */
function world() {
  let now = 1000;
  const where: Record<ModelProvider, CliIdentity | null> = {
    claude: { path: "", version: "sdk" }, codex: { path: "/bin/codex", version: "1" }, grok: { path: "/bin/grok", version: "1" },
  };
  const calls: { provider: ModelProvider; cli: CliIdentity }[] = [];
  const waiting: { resolve: (m: AgentModel[]) => void; reject: (e: Error) => void }[] = [];
  const discover = (provider: ModelProvider) => (cli: CliIdentity) => {
    calls.push({ provider, cli });
    return new Promise<AgentModel[]>((resolve, reject) => waiting.push({ resolve, reject }));
  };
  const catalog = new ModelCatalog({
    clock: () => now, locate: (p) => where[p],
    discover: { claude: discover("claude"), codex: discover("codex"), grok: discover("grok") },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const answer = async (models: AgentModel[] | Error) => {
    await settle();
    const next = waiting.shift()!;
    if (models instanceof Error) next.reject(models); else next.resolve(models);
    await settle();
  };
  return { catalog, calls, where, answer, settle, pass: (s: number) => { now += s; } };
}

describe("the model catalog", () => {
  it("discovers a list when first asked, keeps it for five minutes, then gives it at once while a new one comes", async () => {
    const w = world();
    const first = w.catalog.list("codex");
    await w.answer([listed("gpt-7", true)]);
    expect(await first).toMatchObject({ provider: "codex", status: "ready", models: [{ id: "gpt-7" }], checkedAt: 1000 });
    w.pass(299);
    expect((await w.catalog.list("codex")).status).toBe("ready");
    expect(w.calls).toHaveLength(1);                                         // still good: not asked again
    w.pass(2);
    expect((await w.catalog.list("codex")).models.map((m) => m.id)).toEqual(["gpt-7"]);   // expired: not waited for
    expect(w.calls).toHaveLength(2);                                         // ...but discovered again
    await w.answer([listed("gpt-8")]);
    expect((await w.catalog.list("codex")).models.map((m) => m.id)).toEqual(["gpt-8"]);
    expect(w.calls).toHaveLength(2);
  });

  it("runs one discovery at a time per provider, everyone waiting for the same one", async () => {
    const w = world();
    const asks = [w.catalog.list("grok"), w.catalog.list("grok"), w.catalog.list("grok")];
    const other = w.catalog.list("codex");
    await w.settle();
    expect(w.calls.map((c) => c.provider)).toEqual(["grok", "codex"]);       // one each
    await w.answer([listed("grok-4")]);
    await w.answer([listed("gpt-7")]);
    const lists = await Promise.all(asks);
    expect(lists.every((l) => l.status === "ready" && l.models[0].id === "grok-4")).toBe(true);
    expect((await other).models[0].id).toBe("gpt-7");
  });

  it("starts over when the executable's path or version changes, or when cleared", async () => {
    const w = world();
    const first = w.catalog.list("grok");
    await w.answer([listed("grok-4")]);
    await first;
    w.where.grok = { path: "/bin/grok", version: "2" };                      // updated
    const updated = w.catalog.list("grok");
    await w.settle();
    expect(w.calls.at(-1)!.cli).toEqual({ path: "/bin/grok", version: "2" });
    await w.answer(new Error("offline"));
    expect(await updated).toMatchObject({ status: "default-only", models: [] });   // the old version's list isn't kept
    w.where.grok = { path: "/opt/grok", version: "2" };                      // moved
    const moved = w.catalog.list("grok");
    await w.answer([listed("grok-5")]);
    expect((await moved).models[0].id).toBe("grok-5");
    w.catalog.clear("grok");
    const cleared = w.catalog.list("grok");
    await w.answer([listed("grok-6")]);
    expect((await cleared).models[0].id).toBe("grok-6");
    w.catalog.clear();                                                       // all
    const during = w.catalog.list("grok");
    await w.settle();
    w.catalog.clear("grok");                                                 // while it is being discovered
    await w.answer([listed("grok-7")]);
    expect(await during).toMatchObject({ status: "ready", models: [{ id: "grok-7" }] });   // still installed, not unavailable
    expect(w.calls).toHaveLength(5);
  });

  it("keeps the last good list, marked stale, when discovery fails or goes offline", async () => {
    const w = world();
    const first = w.catalog.list("claude");
    await w.answer([listed("opus"), listed("sonnet")]);
    await first;
    w.pass(301);
    expect((await w.catalog.list("claude")).models).toHaveLength(2);       // the last list, at once
    await w.answer(new Error("Claude Code didn't list its models within 20 seconds."));
    const offline = w.catalog.list("claude");
    expect(await offline).toMatchObject({ status: "stale", models: [{ id: "opus" }, { id: "sonnet" }],
      checkedAt: 1000, problem: "Claude Code didn't list its models within 20 seconds." });
    w.pass(30);
    expect((await w.catalog.list("claude")).status).toBe("stale");
    expect(w.calls).toHaveLength(2);                                         // a failure isn't retried at once
    w.pass(31);
    expect((await w.catalog.list("claude")).status).toBe("stale");         // tried again in the background
    await w.answer([listed("opus")]);
    expect(await w.catalog.list("claude")).toMatchObject({ status: "ready", problem: "" });
  });

  it("offers only the CLI default with no list at all, and nothing for a CLI that isn't installed", async () => {
    const w = world();
    const none = w.catalog.list("codex");
    await w.answer(new Error("not signed in"));
    const list = await none;
    expect(list).toMatchObject({ status: "default-only", models: [], problem: "not signed in" });
    const empty = world();
    const nothing = empty.catalog.list("codex");
    await empty.answer([]);                                                  // an empty list counts as a failure
    expect((await nothing).status).toBe("default-only");
    w.where.grok = null;
    const missing = await w.catalog.list("grok");
    expect(missing).toMatchObject({ status: "unavailable", models: [] });
    expect(w.calls.map((c) => c.provider)).toEqual(["codex"]);               // nothing started for a missing CLI
  });

  it("gives every provider's list at once", async () => {
    const w = world();
    w.where.grok = null;
    const all = w.catalog.lists();
    await w.answer([listed("opus")]);
    await w.answer([listed("gpt-7")]);
    expect(Object.fromEntries(Object.entries(await all).map(([p, l]) => [p, l.status])))
      .toEqual({ claude: "ready", codex: "ready", grok: "unavailable" });
  });
});

describe("the real CLIs' locations", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it("name each executable with a version that changes when the file is replaced, and a missing one as not installed", () => {
    const dir = mkdtempSync(join(tmpdir(), "terminall-models-"));
    dirs.push(dir);
    const grok = join(dir, "grok");
    writeFileSync(grok, "v1");
    const sources = cliSources({
      executables: { claude: "", codex: "", grok: "" }, env: {}, cwd: () => dir, version: "1",
      tools: { find: (name) => (name === "grok" ? grok : null), run: async () => ({ code: 1, stdout: "", stderr: "" }) },
      loadClaude: async () => { throw new Error("not in tests"); },
    });
    expect(sources.locate("claude")).toEqual({ path: "", version: "sdk" });      // the SDK's own executable
    expect(sources.locate("codex")).toBeNull();
    const before = sources.locate("grok")!;
    expect(before.path).toBe(grok);
    writeFileSync(grok, "version two");
    utimesSync(grok, new Date(), new Date(Date.now() + 5000));
    expect(sources.locate("grok")!.version).not.toBe(before.version);
  });
});
