import { describe, expect, it } from "vitest";
import type { AgentService } from "../agent/agentService";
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
