import { describe, expect, it } from "vitest";
import type { AgentTypeView } from "@shared/agent";
import { choiceName, offered, typeEditing, typeLine, typePayload, typeView } from "./agentKinds";

describe("agent types", () => {
  it("to choose from are Ally's own way, which decides by itself, then yours", () => {
    const of = (id: string, builtin: boolean) => ({ id, name: id, builtin }) as AgentTypeView;
    expect(offered([of("product-manager", true), of("custom", true), of("type-1", false)]).map((t) => t.id)).toEqual(["product-manager", "type-1"]);
    expect([choiceName({ id: "product-manager", label: "Ally" }), choiceName({ id: "type-1", label: "Reviewer" })]).toEqual(["Ally decides", "Reviewer"]);
  });

  it("are shown, copied and saved in the shape the core keeps them", () => {
    const saved: AgentTypeView = { id: "product-manager", name: "Ally", description: "Plans", instructions: "You are…",
      sub_agents: [{ id: "planner", label: "Planner", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true },
        { id: "developer", label: "Developer", worker: "claude", instructions: "", read_only: false, keeps_plan: false, up_to: 4 }],
      checks: ["Plan agreed"], max_steps: 12, one_project: true, one_branch: true, builtin: true, sessions: { codex: 1, claude: 1 } };
    const t = typeView(saved);
    expect([t.label, t.rounds, t.slots[0].keepsPlan, t.builtin]).toEqual(["Ally", 12, true, true]);
    expect(typeLine(t)).toBe("Works through Planner, Developer (up to 4), and chooses who does each step · up to 12 steps");
    const copy = typeEditing(t, true);
    expect([copy.id, copy.name]).toEqual(["", "Ally (copy)"]);
    copy.subs[0].label = "Architect";                       // the copy's sub-agents are its own
    expect(t.slots[0].label).toBe("Planner");
    const back = typePayload({ ...copy, checks: ["Plan agreed", " "], steps: "9" });
    expect([back.id, back.max_steps, back.checks, (back.sub_agents as unknown[])[0]]).toEqual(["", 9, ["Plan agreed"],
      { label: "Architect", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true, up_to: 1 }]);
  });
});
