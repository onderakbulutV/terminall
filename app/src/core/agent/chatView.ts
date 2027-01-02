// What the window shows of the agents' steps: their cards and the status bar's summary, in the shapes of
// shared/agent.ts. Reads only.
import { signInNeeded } from "@shared/agentAccounts";
import { oneLine, shortPath } from "@shared/format";
import type {
  AgentCard, AgentProgress, AgentRunChanges, AgentSummary, AgentTargetView, AgentViewOn,
} from "@shared/agent";
import type { AgentChat } from "./chat";
import { executing } from "./chatChains";
import { hms } from "./clockText";
import { agentLabel, ASKING, AWAITING, BLOCKED, DELIVERED, FAILED, IN_FLIGHT, isBackground, targetLabel,
  UNCERTAIN, type Card, type Target } from "./drafts";

export type ChatViewPart = Pick<AgentViewOn, "cards" | "paused">;

/** The agents' steps for the window. */
export function chatView(chat: AgentChat): ChatViewPart {
  return { cards: chat.cards.map((c) => cardJson(chat, c)), paused: executing(chat) };
}

/** For the status bar: the steps running in the background, and how many of them ask you something. */
export function chatSummary(chat: AgentChat): Omit<AgentSummary, "waiting" | "notes"> {
  const runs = chat.cards.filter((c) => chat.runs.runs.has(c.id));
  return { runs: runs.length, asking: runs.filter((c) => c.state === ASKING).length };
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
    retargetable: !settled && !c.sentText && !c.workdir,
    sessionHint: sessionHint(c),
    projects: c.projects.map((p) => ({ root: p.root, label: `${p.name} — ${shortPath(p.root, chat.home)}` })),
    state: c.state, note: c.note, prompt: c.prompt(),
    sent: c.sentText,
    agent: agentLabel(c.agent, ""),
    chain: c.chain, step: c.step, steps: c.chain ? chat.chainCards(c.chain).length : 0,
    chainMode: (chainApproved ? c.chainMode : "") as AgentCard["chainMode"],
    chainRevision: rev,
    input: c.input, inputFrom: c.inputFrom, inputCut: c.inputCut,
    approvable: !c.sentText && !c.workdir && [AWAITING, BLOCKED, FAILED].includes(c.state) && (!c.chain || chainApproved),
    retry: Boolean(c.sentText) && !c.workdir && [AWAITING, BLOCKED, FAILED, UNCERTAIN].includes(c.state),
    editable: !settled && !c.workdir,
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
    subAgents: c.runSubs.map((s) => ({ ...s, steps: [...s.steps] })),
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
