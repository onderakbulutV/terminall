import { describe, expect, it } from "vitest";
import type { AgentLane, AgentMission } from "@shared/agent";
import { talkItems, type TalkItem } from "../agentTalk";
import { makeAgent, makeCard, makeLane, makeMessage } from "../agentTesting";
import { stepRows } from "./stepRows";

const brief = (step: string, card: string, body = {}) => makeMessage({ key: card, type: "brief", round: 1,
  body: { step, slot: step, card, goal: `Build ${step}`, agent: "claude", writes: [`src/${step}`], acceptance: ["Tests pass"], ...body } });
const ended = (states: Record<string, string>) => makeMessage({ key: "end", round: 1, body: { text: "", ended: states } });
const lanes = (...of: Partial<AgentLane>[]) => ({ round: 1, joining: "", lanes: of.map((l) => makeLane(l)) });
const rows = (over: Partial<AgentMission>, cards = [makeCard({ id: "c1", state: "running in the background", running: true })]) => {
  const agent = makeAgent({ state: "step under way", card: "", ...over });
  const item = talkItems(agent.messages, agent.lanes?.round).find((i) => i.kind === "steps") as Extract<TalkItem, { kind: "steps" }>;
  return stepRows(item, agent, cards, { api: "Api", ui: "Ui" });
};

describe("a row of steps that run at the same time", () => {
  it("says what it does and how it stands, and when open who has it, its files and its worktree", () => {
    const [row] = rows({ messages: [brief("api", "c1", { model: "claude-opus-5-6", effort: "xhigh" })], lanes: lanes({ model: "claude-opus-5-6", effort: "xhigh" }) });
    expect(row).toMatchObject({ label: "Api", goal: "Build api", text: "Working", mark: "running", asks: false, note: "", lines: ["Done when: Tests pass"], card: { id: "c1" },
      facts: [["Model", "Claude Code · claude-opus-5-6 · extra high effort"], ["Files", "src/api"], ["Worktree", "a1-r1-api"]] });
    const asking = [makeCard({ id: "c1", state: "waiting for your answer", running: true })];
    expect(rows({ messages: [brief("api", "c1")], lanes: lanes({ held: [{ id: "a", why: "it pushes" }] }), auto: true }, asking)[0]).toMatchObject({ text: "Asks you", asks: true });
    expect(rows({ messages: [brief("api", "c1")], lanes: lanes({}) }, [makeCard({ id: "c1", stopping: true })])[0].text).toBe("Stopping…");
  });

  it("is there before the step is sent, and follows the step that settles its conflict", () => {
    expect(rows({ messages: [], lanes: lanes({ state: "starting", card: "", goal: "" }) })[0]).toMatchObject({ label: "Api", text: "Getting ready", card: null });
    const settling = rows({ messages: [brief("api", "c0"), brief("api", "c1", { goal: "Settle it" })], lanes: lanes({ state: "settling" }) });
    expect(settling).toHaveLength(1);
    expect(settling[0]).toMatchObject({ goal: "Build api", text: "Settling a conflict", card: { id: "c1" } });
  });

  it("says why it didn't go through and where its work is, but not again that you stopped it", () => {
    const note = (l: Partial<AgentLane>) => rows({ messages: [brief("api", "c1")], lanes: lanes(l) })[0].note;
    expect(note({ state: "failed", note: "It broke." })).toBe("It broke.");
    expect(note({ state: "stopped", note: "You stopped it.", kept: true })).toBe("Not in the project, kept on terminall/a1-r1-api.");
    expect(note({ state: "stopped", note: "You stopped it." })).toBe("");
  });

  it("reads the same once the round is over and its lanes are gone", () => {
    const messages = [brief("api", "c1"), brief("ui", "c2"), ended({ api: "stopped", ui: "joined" })];
    const said = (over: Partial<AgentMission>) => rows({ messages, ...over }).map((r) => [r.label, r.text, r.mark]);
    const over = [["Api", "Stopped", "stopped"], ["Ui", "In the project", "done"]];
    expect(said({ lanes: lanes({ state: "stopped" }, { id: "ui", label: "Ui", card: "c2", state: "joined" }) })).toEqual(over);
    expect(said({ lanes: null })).toEqual(over);
    expect(rows({ messages: messages.slice(0, 2), lanes: null, over: true }).map((r) => r.text)).toEqual(["Stopped", "Stopped"]);
  });
});
