// What the window shows of General Agent Chat: the cards, the chains, the requests and the header's summary, in the
// shapes Python's window got (shared/agent.ts). Reads only.
import { isSignInProvider, signInNeeded } from "@shared/agentAccounts";
import { oneLine, shortPath } from "@shared/format";
import type {
  AgentCard, AgentChain, AgentProgress, AgentRunChanges, AgentSummary, AgentTargetView, AgentViewOn,
} from "@shared/agent";
import type { AgentChat } from "./chat";
import { endsOf, executing, isWhole } from "./chatChains";
import { AMBIGUOUS, CLOSED, INTERRUPTED, SILENT } from "./chatTurns";
import { hm, hms } from "./clockText";
import { agentLabel, ASKING, AWAITING, BLOCKED, DELIVERED, FAILED, IN_FLIGHT, isBackground, NEEDS_INPUT, targetLabel,
  UNCERTAIN, WAITING, type Card, type Target } from "./drafts";
import { MAX_REQUEST } from "./chatRequest";

export type ChatViewPart = Pick<AgentViewOn, "cards" | "chains" | "drafting" | "drafted" | "paused" | "maxRequest" |
  "requests" | "ready">;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The chat's part of the window's agent sheet. */
export function chatView(chat: AgentChat): ChatViewPart {
  return {
    cards: chat.cards.map((c) => cardJson(chat, c)),
    chains: [...chat.chains()].map(([chain, steps]) => chainJson(chat, chain, steps)),
    drafting: chat.drafting,
    drafted: Object.fromEntries(chat.drafted),
    paused: executing(chat),
    maxRequest: MAX_REQUEST,
    requests: chat.requests.slice(-8).map((r) => ({
      ts: typeof r.ts === "number" ? r.ts : 0, time: hm(typeof r.ts === "number" ? r.ts : 0), text: str(r.text),
      questions: strings(r.questions), error: str(r.error),
      signIn: r.error && isSignInProvider(r.sign_in) ? signInNeeded(r.sign_in) : null,
    })),
    ready: chat.cards.filter((c) => c.state === AWAITING && !c.sentText && (!c.chain || c.chainMode)).length,
  };
}

/** For the window's header: the chains still under way (each at its first step not delivered yet), how many cards
 *  wait for an approval, and the background runs. */
export function chatSummary(chat: AgentChat): Omit<AgentSummary, "waiting"> {
  const chains: AgentSummary["chains"] = [];
  for (const cards of chat.chains().values()) {
    const current = cards.find((c) => c.state !== DELIVERED);
    if (!current) continue;
    const agent = current.agent || current.target?.agent || "";
    chains.push({ project: cards[0].project, step: current.step, steps: cards.length, state: current.state,
      agent: agentLabel(agent, "") });
  }
  const ready = chat.cards.filter((c) => c.state === AWAITING && !c.sentText
    && (!c.chain || (c.chainMode && c.chainRev === chat.revision(c.chain)))).length;
  const runs = chat.cards.filter((c) => chat.runs.runs.has(c.id));
  return { chains, ready, runs: runs.length, asking: runs.filter((c) => c.state === ASKING).length };
}

/** A chain for the page's Ongoing and Completed tabs: completed once the turn of each of its last steps was seen
 *  over; anything else is ongoing, with a short reason. */
function chainJson(chat: AgentChat, chain: string, cards: Card[]): AgentChain {
  const n = cards.length, ends = endsOf(cards);
  const current = cards.find((c) => c.state !== DELIVERED);
  const last = ends.find((c) => !c.finished) ?? ends[ends.length - 1];
  const name = last.target ? (isBackground(last.target) ? targetLabel(last.target) : last.target.name) : "its session";
  let status: AgentChain["status"] = "ongoing", reason: string;
  if (ends.every((c) => c.finished)) {
    status = "completed";
    reason = `All ${n} steps delivered; the last one finished at ${hm(Math.max(...ends.map((c) => c.finished)))}.`;
  } else if (!isWhole(cards)) {
    reason = "Some of its steps are no longer kept, so terminALL can't confirm that it finished.";
  } else if (!current) {
    const why: Record<string, string> = {
      [CLOSED]: `All ${n} steps delivered; ${name} closed before its last turn was seen finishing.`,
      [INTERRUPTED]: `All ${n} steps delivered; the last one was interrupted in ${name}.`,
      [AMBIGUOUS]: `All ${n} steps delivered; the last prompt appears more than once in ${name}'s record.`,
      [SILENT]: `All ${n} steps delivered; ${name} hasn't written an answer to the last one.`,
    };
    reason = why[chat.lastTurn.get(last.id) ?? ""] ?? `All ${n} steps delivered; waiting for ${name} to finish the last one.`;
  } else {
    reason = `Step ${current.step} of ${n}: ${currentStep(chat, chain, current)}.`;
  }
  const route = cards.map((c) => {
    const who = agentLabel(c.agent || c.target?.agent || "", "");
    return (c.project || "?") + (who ? ` (${who})` : "");
  });
  const first = cards[0];
  return { id: chain, title: oneLine(first.goal || first.source || "Chain", 120), route: route.join(" → "),
    cards: cards.map((c) => c.id), steps: n, status, reason,
    removable: !cards.some((c) => IN_FLIGHT.includes(c.state) || chat.runs.runs.has(c.id)),
    step: current ? current.step : cards[cards.length - 1].step };
}

/** What a chain's first step not delivered yet waits for. */
function currentStep(chat: AgentChat, chain: string, current: Card): string {
  const k = current.step;
  const approved = Boolean(current.chainMode) && current.chainRev === chat.revision(chain);
  if (current.state === NEEDS_INPUT) return "needs input";
  if (!approved && !current.sentText && (current.state === AWAITING || current.state === WAITING)) {
    return k === 1 ? "drafted, approve the chain to start it" : "approve the chain again";
  }
  if (current.state === WAITING) return `waiting for step ${k - 1}'s answer`;
  return current.state;
}

/** A session to show in a card's selector, with what tells two alike apart (window, folder). */
function targetJson(chat: AgentChat, c: Card, t: Target): AgentTargetView {
  const nearby = Boolean(c.root) && t.root !== c.root;       // a session working in a folder above
  return { sid: t.sid, name: t.name, provider: agentLabel(t.agent), tty: t.tty, folder: shortPath(t.root, chat.home),
    linked: t.linked, label: targetLabel(t) + (nearby ? ` · ${shortPath(t.root, chat.home)}` : "") };
}

/** What the user needs to do when no session can take the card ("" when one can). */
function sessionHint(c: Card): string {
  if (c.choices.length) return "";
  if (!c.root) return "Choose the project first.";
  return `Open a ${agentLabel(c.agent, "Claude Code or Codex")} session in ${c.project}.`;
}

/** How a sent card is getting on: its run's activity, or its session's replies since it was sent. */
function progressOf(chat: AgentChat, c: Card): AgentProgress | null {
  const t = c.target;
  if (isBackground(t) && c.sentText) {
    const messages = c.runLog.filter((x) => x[1] === "message");
    const doing = [...c.runLog].reverse().find((x) => x[1] === "activity")?.[2] ?? "";
    return { status: c.state, doing: oneLine(doing, 120), replies: messages.length,
      last: messages.length ? oneLine(messages[messages.length - 1][2], 200) : "" };
  }
  if (!t || ![DELIVERED, UNCERTAIN, ...IN_FLIGHT].includes(c.state)) return null;
  const s = chat.world.find(t.sid);
  const replies = (s?.main?.turns ?? []).filter((x) => x.role === "assistant" && x.ts > c.sentAt);
  const activity = s?.activity(chat.clock());
  return { status: activity ? activity.status : "closed", doing: activity ? oneLine(activity.doing, 120) : "",
    replies: replies.length, last: replies.length ? oneLine(replies[replies.length - 1].text, 200) : "" };
}

/** One card (Python's _card_json). */
export function cardJson(chat: AgentChat, c: Card): AgentCard {
  const t = c.target;
  const rev = c.chain ? chat.revision(c.chain) : "";
  const chainApproved = Boolean(c.chainMode) && c.chainRev === rev;
  const running = chat.runs.runs.has(c.id);
  const settled = IN_FLIGHT.includes(c.state) || c.state === DELIVERED;
  return {
    id: c.id, project: c.project, root: c.root ? shortPath(c.root, chat.home) : "",
    goal: c.goal, changes: c.changes, constraints: c.constraints, acceptance: c.acceptance,
    assumptions: c.assumptions, source: c.source,
    target: t ? { ...targetJson(chat, c, t), available: !c.targetLost, lost: c.targetLost } : null,
    choices: c.choices.map((x) => targetJson(chat, c, x)),
    retargetable: !settled && !c.sentText,
    sessionHint: sessionHint(c),
    projects: c.projects.map((p) => ({ root: p.root, label: `${p.name} — ${shortPath(p.root, chat.home)}` })),
    state: c.state, note: c.note, prompt: c.prompt(),
    sent: c.sentText,
    agent: agentLabel(c.agent, ""),
    chain: c.chain, step: c.step, steps: c.chain ? chat.chainCards(c.chain).length : 0,
    chainMode: (chainApproved ? c.chainMode : "") as AgentCard["chainMode"],
    chainRevision: rev,
    input: c.input, inputFrom: c.inputFrom, inputCut: c.inputCut,
    approvable: !c.sentText && [AWAITING, BLOCKED, FAILED].includes(c.state) && (!c.chain || chainApproved),
    retry: Boolean(c.sentText) && [AWAITING, BLOCKED, FAILED, UNCERTAIN].includes(c.state),
    editable: !settled,
    // a card on its own can be taken off the list once it is no longer on its way (a chain's steps go with it)
    removable: !c.chain && !c.owner && !IN_FLIGHT.includes(c.state) && !running,
    owner: c.owner, round: c.round, slot: c.slot,
    progress: progressOf(chat, c),
    background: isBackground(t),
    running,
    stopping: running && chat.runs.stopping.has(c.id),
    cleanupIncomplete: chat.runs.cleanupIncomplete(c.id),
    cleanupUnverified: chat.runs.cleanupUnverified(c.id),
    approvals: running ? [...c.runApprovals] : [],
    runLog: c.runLog.slice(-12).map(([ts, kind, text]) => ({ time: hms(ts), kind, text })),
    answer: c.runAnswer,
    runChanges: Object.keys(c.runChanges).length ? (c.runChanges as unknown as AgentRunChanges) : null,
    log: c.log.slice(-8).map(([ts, state, note]) => ({ time: hms(ts), state, note })),
    signIn: cardSignIn(c),
  };
}

/** The sign-in a failed card's run needs, while it stays failed. */
export function cardSignIn(c: Card): AgentCard["signIn"] {
  return c.state === FAILED && c.signIn ? signInNeeded(c.signIn) : null;
}
