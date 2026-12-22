// The rows of an agent's steps that run side by side, without the DOM. They come from what was sent, so a round's list
// stays as it was once it is over; while it goes on, each step's lane adds how it stands now.
import type { AgentCard, AgentLane, AgentMission } from "@shared/agent";
import { laneAsks, workerName } from "../agentState";
import { bubbleFor, effortName, laneId, stepState, type StepState, type TalkItem } from "../agentTalk";

const STATE: Record<AgentLane["state"], [string, StepState]> = {
  starting: ["Getting ready", "running"], working: ["Working", "running"], settling: ["Settling a conflict", "running"],
  ready: ["Done", "done"], joined: ["In the project", "done"], unchanged: ["Done, changed nothing", "done"],
  outside: ["Left its files", "failed"], failed: ["Didn't go through", "failed"], stopped: ["Stopped", "stopped"],
};
const SAID: Record<StepState, string> = { running: "Working", done: "Done", partial: "Done in part", failed: "Didn't go through", stopped: "Stopped" };

export interface StepRow {
  id: string;
  label: string;
  goal: string;
  text: string;
  mark: StepState;
  asks: boolean;
  /** Why it didn't go through, and where its work is. */
  note: string;
  /** What the open row says: "Model", "Files", "Worktree". */
  facts: [string, string][];
  lines: string[];
  card: AgentCard | null;
}

export function stepRows(item: Extract<TalkItem, { kind: "steps" }>, agent: AgentMission, cards: AgentCard[],
  labels: Record<string, string>): StepRow[] {
  const lanes = agent.lanes?.round === item.round ? agent.lanes.lanes : [];
  const ids = [...new Set([...item.briefs.map(laneId), ...lanes.map((l) => l.id)])];
  const ended = (item.end?.body.ended ?? {}) as Record<string, AgentLane["state"]>;
  return ids.map((id) => {
    const lane = lanes.find((l) => l.id === id);
    const briefs = item.briefs.filter((m) => laneId(m) === id);          // a second one settles its conflict
    const first = briefs[0]?.body ?? {}, last = briefs[briefs.length - 1];
    const text = (key: string) => (typeof last?.body[key] === "string" ? last.body[key] as string : "");
    const card = cards.find((c) => c.id === (lane?.card || text("card"))) ?? null;
    const asks = Boolean(lane && laneAsks(agent, lane, card));
    const state = lane?.state ?? ended[id];
    const [said, mark] = STATE[state] ?? (() => {
      const s = last ? stepState(agent.messages, agent.messages.indexOf(last), !agent.over && !agent.paused) : "stopped";
      return [SAID[s], s] as const;
    })();
    const effort = lane?.effort || text("effort");
    const files = lane?.writes ?? (Array.isArray(last?.body.writes) ? last.body.writes as string[] : []);
    const facts: [string, string][] = [
      ["Model", [lane?.worker || (text("agent") === "any" ? text("worker") : workerName(text("agent"))), lane?.model || text("model"), effort && `${effortName(effort)} effort`].filter(Boolean).join(" · ")],
      ["Files", files.join(", ")], ["Worktree", lane?.folder ?? ""]];
    return {
      id, label: lane?.label || labels[text("slot")] || id, goal: (typeof first.goal === "string" && first.goal) || lane?.goal || "",
      text: card?.stopping ? "Stopping…" : asks ? "Asks you" : said, mark, asks,
      note: lane ? [mark === "running" || state === "stopped" ? "" : lane.note, lane.kept ? `Not in the project, kept on ${lane.branch}.` : ""].filter(Boolean).join(" ") : "",
      facts: facts.filter(([, v]) => v), lines: last ? bubbleFor(last, "").lines : [], card,
    };
  });
}
