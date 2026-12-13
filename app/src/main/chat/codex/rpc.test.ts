import { describe, expect, it } from "vitest";
import { RpcConnection, type LineWire } from "./rpc";

function pair() {
  const sent: unknown[] = [];
  let hear: (line: string) => void = () => undefined;
  let gone: (why: string) => void = () => undefined;
  const wire: LineWire = { send: (l) => void sent.push(JSON.parse(l)), onLine: (f) => { hear = f; }, onClose: (f) => { gone = f; }, close: () => gone("") };
  const notes: unknown[] = [];
  const closed: string[] = [];
  const rpc = new RpcConnection(wire, {
    notification: (method, params) => void notes.push([method, params]),
    request: async (method) => { if (method === "ok") return { done: true }; throw new Error("can't"); },
    closed: (why) => void closed.push(why),
  });
  return { rpc, sent, notes, closed, hear: (m: unknown) => hear(JSON.stringify(m)), gone: (why: string) => gone(why) };
}

describe("a JSON-RPC connection over lines", () => {
  it("matches answers to requests by id, and rejects an error answer", async () => {
    const { rpc, sent, hear } = pair();
    const a = rpc.request("a", { x: 1 });
    const b = rpc.request("b", {});
    hear({ id: 2, error: { message: "no" } });
    hear({ id: 1, result: { y: 2 } });
    expect(sent).toEqual([{ id: 1, method: "a", params: { x: 1 } }, { id: 2, method: "b", params: {} }]);
    await expect(a).resolves.toEqual({ y: 2 });
    await expect(b).rejects.toThrow("no");
  });

  it("hands notifications on, and answers the other end's requests, with an error when it can't", async () => {
    const { sent, notes, hear } = pair();
    hear({ method: "turn/started", params: { t: 1 } });
    hear({ id: 7, method: "ok", params: {} });
    hear({ id: 8, method: "other", params: {} });
    hear("not json" as unknown);
    await new Promise((r) => setTimeout(r, 0));
    expect(notes).toEqual([["turn/started", { t: 1 }]]);
    expect(sent).toEqual([{ id: 7, result: { done: true } }, { id: 8, error: { code: -32601, message: "can't" } }]);
  });

  it("rejects what is still waiting when the other end goes away, once", async () => {
    const { rpc, closed, gone } = pair();
    const waiting = rpc.request("a", {});
    gone("it crashed");
    gone("again");
    await expect(waiting).rejects.toThrow("it crashed");
    await expect(rpc.request("b", {})).rejects.toThrow("Codex isn't running.");
    expect(closed).toEqual(["it crashed"]);
  });
});
