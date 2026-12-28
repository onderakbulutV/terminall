import { describe, expect, it } from "vitest";
import { agentFor, named, rememberAgent, type Store } from "./lastAgent";

const memory = (start = "{}"): Store => {
  let value = start;
  return { getItem: () => value, setItem: (_k, v) => { value = v; } };
};

describe("the agent a new chat or terminal starts with", () => {
  it("is the one last used for it in the workspace, else anywhere, else the first installed", () => {
    const store = memory();
    expect(agentFor("chat", "w1", ["claude", "codex"], store)).toBe("claude");
    rememberAgent("chat", "w1", "codex", store);
    rememberAgent("terminal", "w1", "grok", store);
    rememberAgent("chat", "w2", "claude", store);
    expect([agentFor("chat", "w1", ["claude", "codex"], store), agentFor("chat", "w3", ["claude", "codex"], store)]).toEqual(["codex", "claude"]);
    expect(agentFor("terminal", "w2", ["claude", "codex", "grok"], store)).toBe("grok");
  });

  it("is never one that isn't installed, and nothing when none is", () => {
    const store = memory();
    rememberAgent("terminal", "w1", "grok", store);
    expect(agentFor("terminal", "w1", ["claude"], store)).toBe("claude");
    expect(agentFor("chat", "w1", [], store)).toBeNull();
    for (const bad of ["not json", "[]", '{"chat:w1":"someone"}']) expect(agentFor("chat", "w1", ["codex"], memory(bad))).toBe("codex");
  });

  it("can be found by its name in a long list", () => {
    expect([named(["claude", "codex", "grok"], " CO"), named(["claude", "grok"], ""), named(["claude"], "x")]).toEqual([["claude", "codex"], ["claude", "grok"], []]);
  });
});
