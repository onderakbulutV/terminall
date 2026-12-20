import { describe, expect, it } from "vitest";
import type { ProviderModels } from "@shared/agentModels";
import { defaultAgent } from "../config/agentSettings";
import { AgentService } from "../agent/agentService";
import type { AgentChat } from "../agent/chat";
import { ModelCatalog } from "../agent/modelCatalog";
import { listed } from "../agent/modelTesting";
import type { Agents } from "../agent/supervisor";
import { agentHandlers } from "./agent";

const service = (enabled: boolean, typingInto: string) =>
  ({ enabled, chat: { busyWith: (sid: string) => sid === typingInto } }) as unknown as AgentService;

describe("the agent queries", () => {
  it("say whether a task card is being typed into a session, so a message typed by hand waits", () => {
    expect(agentHandlers.agentBusy({ sid: "s1" }, { agent: service(true, "s1") })).toEqual({ busy: true });
    expect(agentHandlers.agentBusy({ sid: "s2" }, { agent: service(true, "s1") })).toEqual({ busy: false });
    expect(agentHandlers.agentBusy({ sid: "s1" }, { agent: service(false, "s1") })).toEqual({ busy: false });
    expect(agentHandlers.agentBusy({ sid: "s1" }, {})).toEqual({ busy: false });       // no chat here: nothing types
  });
});

describe("the agentBusy query through the router", () => {
  it("is answered, not refused as unknown", async () => {
    const { answer } = await import("../queries");
    const reply = await answer("agentBusy", { sid: "s1" }, { dashboard: { sessions: [] }, now: 0, agent: service(true, "s1") } as never);
    expect(reply).toEqual({ ok: true, result: { busy: true } });
  });
});

describe("the agentModels query", () => {
  const ids = (cli: { path: string }) => `${cli.path}-model`;

  /** A real catalog over made-up CLIs: Claude Code lists once then fails, Codex never lists, Grok isn't installed. */
  function setup() {
    let now = 1000;
    let claudeFails = false;
    const catalog = new ModelCatalog({
      clock: () => now, ttl: 300, retryAfter: 60,
      locate: (p) => (p === "grok" ? null : { path: p, version: "1" }),
      discover: {
        claude: async (cli) => { if (claudeFails) throw new Error("It isn't signed in."); return [{ id: ids(cli), label: "Claude model", isDefault: true }]; },
        codex: async () => { throw new Error("codex exited"); },
        grok: async () => [listed("grok-x")],
      },
    });
    const chat = { inbox: { problems: [] }, cards: [] } as unknown as AgentChat;
    const agents = { types: { problems: [] } } as unknown as Agents;
    const agent = new AgentService({ chat, agents, settings: defaultAgent(), models: catalog });
    return { agent, later: (s: number) => { now += s; }, failClaude: () => { claudeFails = true; } };
  }

  it("brings each agent's discovered list to the window through the router, with its state", async () => {
    const { answer } = await import("../queries");
    const { agent, later, failClaude } = setup();
    const ctx = { dashboard: { sessions: [] }, now: 0, agent } as never;
    const first = await answer("agentModels", {}, ctx);
    expect(first.ok).toBe(true);
    const lists = (first as { result: Record<string, ProviderModels> }).result;
    expect(lists.claude).toMatchObject({ status: "ready", models: [{ id: "claude-model", label: "Claude model", isDefault: true }], checkedAt: 1000 });
    expect(lists.codex).toMatchObject({ status: "default-only", models: [], checkedAt: 0, problem: "codex exited" });
    expect(lists.grok).toEqual({ provider: "grok", status: "unavailable", models: [], checkedAt: 0, problem: "" });
    // past the list's lifetime, discovery fails: the last good list stays, marked stale
    failClaude();
    later(301);
    const meanwhile = (await answer("agentModels", {}, ctx)) as { result: Record<string, ProviderModels> };
    expect(meanwhile.result.claude).toMatchObject({ status: "ready", models: [{ id: "claude-model" }] });   // not waited for
    await new Promise((r) => setTimeout(r, 0));
    const again = (await answer("agentModels", {}, ctx)) as { result: Record<string, ProviderModels> };
    expect(again.result.claude).toMatchObject({ status: "stale", models: [{ id: "claude-model" }], checkedAt: 1000,
      problem: "It isn't signed in." });
  });

  it("offers only each CLI's default where no catalog was given, and is refused where the chat isn't running", async () => {
    const chat = { inbox: { problems: [] }, cards: [] } as unknown as AgentChat;
    const agents = { types: { problems: [] } } as unknown as Agents;
    const lists = await agentHandlers.agentModels({}, { agent: new AgentService({ chat, agents, settings: defaultAgent() }) });
    expect(Object.values(lists).map((l) => [l.provider, l.status, l.models])).toEqual([
      ["claude", "default-only", []], ["codex", "default-only", []], ["grok", "default-only", []]]);
    expect(() => agentHandlers.agentModels({}, {})).toThrow("Agents aren't available here.");
  });
});
