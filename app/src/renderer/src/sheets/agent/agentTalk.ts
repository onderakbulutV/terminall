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
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** One message as a bubble. `agentName` names the supervisor; `labels`: its sub-agents' names by id. */
export function bubbleFor(m: Pick<AgentMessage, "type" | "from" | "body">, agentName: string,
  labels: Record<string, string> = {}): Bubble {
  const b: Body = m.body ?? {};
  const worker = (slot: unknown, fallback: string) => (labels[str(slot)] ? `${labels[str(slot)]} · ${fallback}` : fallback);
  if (m.type === "brief") {
    return { side: "agent", who: agentName, tone: "", detail: false,
      title: `To ${worker(b.slot, str(b.worker) || str(b.project))}: ${str(b.goal)}`,
      lines: [...strs(b.changes), ...strs(b.acceptance).map((a) => "Done when: " + a)] };
  }
  if (m.type === "report") {
    const raw = str(b.status);
    const status = raw === "unknown" ? "no readable report" : raw;
    return { side: "worker", who: worker(b.slot, str(b.worker) || "Worker"), detail: false,
      tone: raw === "done" ? "good" : raw === "partial" ? "" : "warn",
      title: `${status.charAt(0).toUpperCase()}${status.slice(1)}: ${str(b.summary) || str(b.problem)}`,
      lines: [...strs(b.changes).map((c) => "Changed: " + c), ...strs(b.checks).map((c) => "Checked: " + c),
        ...strs(b.questions).map((q) => "Asks: " + q)] };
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
  const text = str(b.text);
  const warn = /refused|didn't get an answer|no usable answer|has closed/.test(text);
  const held = /^Auto mode left this for you/.test(text);     // the safety check stopped it: yours to answer
  const auto = /^Auto mode /.test(text);                     // what auto mode allowed, and when it changed
  return { side: "system", who: "terminALL", tone: warn || held ? "warn" : auto ? "auto" : "", title: text, lines: [],
    detail: !warn && !auto };
}

/** The divider that starts round `m.round` when the conversation's last round was `last`, or "" for none. */
export function roundBreak(last: number | undefined, m: Pick<AgentMessage, "round">): string {
  return m.round > 0 && m.round !== last ? `Round ${m.round}` : "";
}

/** The messages not shown yet (`shown`: their keys), in order. */
export function newMessages<M extends Pick<AgentMessage, "key">>(messages: M[], shown: Set<string>): M[] {
  return messages.filter((m) => !shown.has(m.key));
}

export type TalkItem = { kind: "round"; key: string; label: string } | { kind: "message"; key: string; message: AgentMessage };

/** The conversation in order: a divider before each new round, then the messages. */
export function talkItems(messages: AgentMessage[]): TalkItem[] {
  const items: TalkItem[] = [];
  let last: number | undefined;
  for (const m of messages) {
    const label = roundBreak(last, m);
    if (label) items.push({ kind: "round", key: `round-${m.key}`, label });
    if (m.round > 0) last = m.round;
    items.push({ kind: "message", key: m.key, message: m });
  }
  return items;
}

/** How many of `added` count as new for the jump button: routine ones only while every message is shown. */
export function unseenOf(added: AgentMessage[], showAll: boolean): number {
  return added.filter((m) => showAll || !bubbleFor(m, "").detail).length;
}

/** The avatar's letter. */
export const initial = (who: string): string => who.trim().charAt(0).toUpperCase();
