import { expect, it } from "vitest";
import { AGENT_ACTIONS } from "@shared/agent";
import * as actions from "./agentActions";

it("names every call the window may make, so none is missing from its bridge", () => {
  const handlers = Object.values(actions).find((v) => typeof v === "object" && v !== null && "agentsCreate" in v) as Record<string, unknown>;
  expect([...AGENT_ACTIONS].sort()).toEqual(Object.keys(handlers).sort());
});
