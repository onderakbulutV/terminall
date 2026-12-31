// Made-up cards, agents and messages for the agent sheet's tests: each starts plain, a test sets only what it is about.
import type { AgentCard, AgentChosenTarget, AgentLane, AgentMessage, AgentMission } from "@shared/agent";

export function makeCard(over: Partial<AgentCard> = {}): AgentCard {
  return {
    id: "c1", project: "acme-api", root: "~/code/acme-api", goal: "Add retries", changes: [], constraints: [], acceptance: [],
    assumptions: [], source: "", target: null, choices: [], retargetable: true, sessionHint: "", projects: [],
    state: "awaiting approval", note: "", prompt: "Add retries", sent: "", agent: "", chain: "", step: 0, steps: 0,
    chainMode: "", chainRevision: "", input: "", inputFrom: "", inputCut: 0, approvable: false, retry: false, editable: true,
    removable: true, owner: "", round: 0, slot: "", progress: null, background: false, running: false, stopping: false,
    cleanupIncomplete: false, cleanupUnverified: false, approvals: [], runLog: [], subAgents: [], answer: "", runChanges: null, log: [],
    signIn: null,
    ...over,
  };
}

export function makeTarget(over: Partial<AgentChosenTarget> = {}): AgentChosenTarget {
  return { sid: "s1", name: "acme-api", provider: "Claude", tty: "ttys003", folder: "~/code/acme-api", linked: true,
    label: "Claude · acme-api (ttys003)", available: true, lost: "", ...over };
}

export function makeAgent(over: Partial<AgentMission> = {}): AgentMission {
  return {
    id: "a1", name: "Retry", role: "", goal: "", criteria: [], constraints: [], projects: [], agents: [], mode: "ask", auto: false, github: "ask", planPending: false, steerable: false,
    rounds: 6, limit: 6, round: 0, state: "planning the next step", note: "", paused: false, thinking: false, supervisor: "",
    card: "", held: [], created: "", over: false, active: true, canReply: true, removable: false, criteriaMet: [], kind: "custom",
    kindLabel: "Custom agent", branch: "", instructions: "", slots: [], plan: null, phases: [], phase: 0, messages: [], signIn: null,
    deliverable: false, pull: null, pullBusy: false, pullMergeWhy: "", helpers: [], lanes: null,
    ...over,
  };
}

export function makeLane(over: Partial<AgentLane> = {}): AgentLane {
  return { id: "api", slot: "api", label: "Api", card: "c1", state: "working", note: "", goal: "Build the API", worker: "Claude Code", model: "", effort: "",
    writes: ["src/api"], folder: "a1-r1-api", branch: "terminall/a1-r1-api", kept: false, held: [], ...over };
}

export function makeMessage(over: Partial<AgentMessage> = {}): AgentMessage {
  return { key: "1", type: "note", from: "terminall", to: "", round: 0, time: "14:05:09", body: {}, raw: "{}", ...over };
}
