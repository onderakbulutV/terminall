import { describe, expect, it } from "vitest";
import type { AgentTypeView } from "@shared/agent";
import { sessionsLine, typeEditing, typeLine, typePayload, typeView } from "./agentKinds";

describe("agent types", () => {
  it("are shown, copied and saved in the shape the core keeps them", () => {
    const saved: AgentTypeView = { id: "product-manager", name: "Product manager", description: "Plans", instructions: "You are…",
      sub_agents: [{ id: "planner", label: "Planner", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true },
        { id: "developer-1", label: "Developer 1", worker: "claude", instructions: "", read_only: false, keeps_plan: false }],
      checks: ["Plan agreed"], max_steps: 12, one_project: true, one_branch: true, builtin: true, sessions: { codex: 1, claude: 1 } };
    const t = typeView(saved);
    expect([t.label, t.rounds, t.slots[0].keepsPlan, t.builtin]).toEqual(["Product manager", 12, true, true]);
    expect(sessionsLine({ codex: 1, claude: 2 })).toBe("1 Codex and 2 Claude Code sessions");
    expect(sessionsLine({ claude: 1 })).toBe("1 Claude Code session");
    expect(sessionsLine({})).toBe("");
    expect(typeLine(t)).toBe("Works through Planner (Codex), Developer 1 (Claude Code) · needs at most 1 Codex and 1 Claude Code sessions · up to 12 steps");
    const copy = typeEditing(t, true);
    expect([copy.id, copy.name]).toEqual(["", "Product manager (copy)"]);
    copy.subs[0].label = "Architect";                       // the copy's sub-agents are its own
    expect(t.slots[0].label).toBe("Planner");
    const back = typePayload({ ...copy, checks: ["Plan agreed", " "], steps: "9" });
    expect([back.id, back.max_steps, back.checks, (back.sub_agents as unknown[])[0]]).toEqual(["", 9, ["Plan agreed"],
      { label: "Architect", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true }]);
  });
});
