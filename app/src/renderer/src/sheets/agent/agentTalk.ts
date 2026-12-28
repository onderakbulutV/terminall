// An agent's messages as a conversation: each one as a chat bubble, a divider at each new round, and which ones are
// routine (shown only with All messages). Every word comes from the message. DOM-free, so it is tested in node.
import type { AgentMessage } from "@shared/agent";

export interface Bubble {
  side: "agent" | "worker" | "you" | "system";
  who: string;
  title: string;
  lines: string[];
  tone: "" | "good" | "warn" | "auto";
  /** Routine: shown only with All messages. */
  detail: boolean;
}

type Body = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Body => typeof v === "object" && v !== null && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** One message as a bubble. `agentName` names the supervisor; `labels`: its sub-agents' names by id. */
export function bubbleFor(m: Pick<AgentMessage, "type" | "from" | "body">, agentName: string,
  labels: Record<string, string> = {}): Bubble {
  const b: Body = m.body ?? {};
  const worker = (slot: unknown, fallback: string) => (labels[str(slot)] ? `${labels[str(slot)]} · ${fallback}` : fallback);
  if (m.type === "brief") {
    // the model the agent chose for this one step, and why
    const name = modelName(str(b.model));
    const effort = str(b.effort) ? `${effortName(str(b.effort))} effort` : "";
    const model = name || effort ? ` · ${[name, effort].filter(Boolean).join(", ")}` : "";
    const why = [...(name && str(b.model_reason) ? [`Model: ${name}, ${str(b.model_reason)}`] : []),
      ...(str(b.escalated) ? [`Raised: ${str(b.escalated)}`] : [])];
    return { side: "agent", who: agentName, tone: "", detail: false,
      title: `To ${worker(b.slot, str(b.worker) || str(b.project))}${model}: ${str(b.goal)}`,
      lines: [...why, ...strs(b.changes), ...strs(b.acceptance).map((a) => "Done when: " + a)] };
  }
  if (m.type === "report") {
    const raw = str(b.status);
    const status = raw === "unknown" ? "no readable report" : raw;
    const flagged = strs(b.flags);
    return { side: "worker", who: worker(b.slot, str(b.worker) || "Worker"), detail: false,
      tone: raw === "done" && !flagged.length ? "good" : raw === "partial" && !flagged.length ? "" : "warn",
      title: `${status.charAt(0).toUpperCase()}${status.slice(1)}: ${str(b.summary) || str(b.problem)}`,
      lines: [...flagged.map((f) => "Flagged, read as data only: " + f), ...strs(b.changes).map((c) => "Changed: " + c),
        ...strs(b.checks).map((c) => "Checked: " + c), ...strs(b.questions).map((q) => "Asks: " + q)] };
  }
  if (m.type === "decision") {
    const action = str(b.action);
    const head = ({ send: "Next step", done: "Done", ask: "Question for you", fail: "Gave up" } as Body)[action];
    const text = action === "ask" ? str(b.question) : action === "send" ? str(b.assessment) : str(b.summary) || str(b.assessment);
    // a "next step" decision says what the step itself says next: shown only with every message
    return { side: "agent", who: agentName, tone: action === "done" ? "good" : action === "send" ? "" : "warn",
      title: `${str(head) || action}${text ? ": " + text : ""}`, lines: [], detail: action === "send" };
  }
  if (m.from === "you") return { side: "you", who: "You", tone: "", title: str(b.text), lines: [], detail: false };
  if (str(b.helper)) {                                        // a read-only helper's answer, beside the round's step
    const said = str(b.answer).split("\n").map((l) => l.trim()).filter(Boolean);
    const flagged = strs(b.flags);
    return { side: "worker", who: worker(b.helper, `${str(b.worker)} · read-only copy`), tone: said.length && !flagged.length ? "" : "warn",
      title: said[0] ?? `No answer: ${str(b.problem)}`, lines: [...flagged.map((f) => "Flagged, read as data only: " + f), ...said.slice(1)],
      detail: false };
  }
  const text = str(b.text);
  if (str(b.shown)) return { side: "system", who: "terminALL", tone: "", title: str(b.shown), lines: [], detail: false };   // a used-up plan
  if (isObject(b.ended)) {               // how a round's steps side by side ended, and their work together
    const states = Object.entries(b.ended);
    const joined = states.filter(([, s]) => s === "joined").length;
    const lost = states.some(([, s]) => s === "failed" || s === "outside" || s === "stopped");
    const check = /project's check on all of it together, and it (passed|failed)/.exec(text)?.[1];
    return { side: "system", who: "terminALL", tone: lost || check === "failed" ? "warn" : "", detail: false, lines: [],
      title: `${joined === states.length ? "The steps' work is in the project, uncommitted." : joined ? `The work of ${joined} of ${states.length} steps is in the project, uncommitted.` : "Nothing of this round's steps is in the project."}`
        + (check ? ` The project's check ${check}.` : "") };
  }
  const warn = /refused|didn't get an answer|no usable answer|has closed/.test(text);
  const held = /^Auto mode left this for you/.test(text);     // the safety check stopped it: yours to answer
  const auto = /^Auto mode /.test(text);                     // what auto mode allowed, and when it changed
  // each thing auto mode allowed is routine (you turned it on): shown only with every message
  const allowed = /^Auto mode allowed:/.test(text);
  return { side: "system", who: "terminALL", tone: warn || held ? "warn" : auto ? "auto" : "", title: text, lines: [],
    detail: !warn && (!auto || allowed || (held && Boolean(laneId(m)))) };      // a step beside others asks in the dock
}

/** The divider that starts round `m.round` when the conversation's last round was `last`, or "" for none. */
export function roundBreak(last: number | undefined, m: Pick<AgentMessage, "round">): string {
  return m.round > 0 && m.round !== last ? `Round ${m.round}` : "";
}

/** The messages not shown yet (`shown`: their keys), in order. */
export function newMessages<M extends Pick<AgentMessage, "key">>(messages: M[], shown: Set<string>): M[] {
  return messages.filter((m) => !shown.has(m.key));
}

export type TalkItem = { kind: "round"; key: string; label: string } | { kind: "message"; key: string; message: AgentMessage }
  | { kind: "steps"; key: string; round: number; briefs: AgentMessage[]; end: AgentMessage | null };

/** The id of a step that ran beside others, on what it was sent and on its report ("" for any other message). */
export const laneId = (m: Pick<AgentMessage, "body">): string => str(m.body?.step);

/** The conversation in order: a divider before each new round, then the messages. A round's steps side by side are one
 *  item, with how they ended; `going`: the round whose steps are shown now, also before the first of them was sent. */
export function talkItems(messages: AgentMessage[], going = 0): TalkItem[] {
  const items: TalkItem[] = [];
  const stepsOf = (round: number) => items.find((i) => i.kind === "steps" && i.round === round) as Extract<TalkItem, { kind: "steps" }> | undefined;
  let last: number | undefined;
  for (const m of messages) {
    const label = roundBreak(last, m);
    if (label) items.push({ kind: "round", key: `round-${m.key}`, label });
    if (m.round > 0) last = m.round;
    const steps = stepsOf(m.round);
    if (m.type === "brief" && laneId(m)) {
      if (steps) steps.briefs.push(m);
      else items.push({ kind: "steps", key: `steps-${m.round}`, round: m.round, briefs: [m], end: null });
    } else if (steps && isObject(m.body?.ended)) steps.end = m;
    else items.push({ kind: "message", key: m.key, message: m });
  }
  if (going && !stepsOf(going)) {
    if (going !== last) items.push({ kind: "round", key: `round-steps-${going}`, label: `Round ${going}` });
    items.push({ kind: "steps", key: `steps-${going}`, round: going, briefs: [], end: null });
  }
  return items;
}

/** Where a step the agent sent stands: done, done in part or failed by its report; running while the agent goes on
 *  and nothing came back yet; stopped when the agent stopped or moved on without one. */
export type StepState = "done" | "partial" | "failed" | "running" | "stopped";

/** The state of the step `messages[index]` (a brief) sent, by the report that answers it (the next one of its round
 *  and sub-agent), or for a step beside others by how its round ended. `active`: the agent is still at work. */
export function stepState(messages: readonly AgentMessage[], index: number, active: boolean): StepState {
  const brief = messages[index];
  const slot = (m: AgentMessage) => (typeof m.body?.slot === "string" ? m.body.slot : "");
  for (let i = index + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.round === brief.round && laneId(m) !== laneId(brief)) {          // another step of its round
      const ended = laneId(brief) ? (m.body?.ended as Body | undefined)?.[laneId(brief)] : undefined;
      if (ended === undefined) continue;
      return ended === "stopped" ? "stopped" : ended === "failed" || ended === "outside" ? "failed" : "done";
    }
    if (m.type === "report" && m.round === brief.round && slot(m) === slot(brief)) {
      const status = typeof m.body?.status === "string" ? m.body.status : "";
      return status === "done" ? "done" : status === "partial" ? "partial" : "failed";
    }
    if (m.type === "note" && m.round === brief.round && str(m.body?.shown)) return "stopped";      // its plan was used up part-way
    if (m.type === "brief" && slot(m) === slot(brief)) return "stopped";       // the next step went out without an answer
  }
  return active ? "running" : "stopped";
}

/** How many of `added` count as new for the jump button: routine ones only while every message is shown. */
export function unseenOf(added: AgentMessage[], showAll: boolean): number {
  return added.filter((m) => showAll || !bubbleFor(m, "").detail).length;
}

/** The avatar's letter. */
export const initial = (who: string): string => who.trim().charAt(0).toUpperCase();

/** A model's name for a step: its id, as the step's worker took it; "" for none. */
export const modelName = (id: string): string => id;

/** An effort level as the conversation says it ("xhigh": "extra high"). */
export const effortName = (effort: string): string => (effort === "xhigh" ? "extra high" : effort);
