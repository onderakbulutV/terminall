// Task cards: one per project, with the prompt that will be sent and the session it goes to. No UI code and
// no side effects: drafting, editing and routing never touch a terminal.
//
// A card is approved for an exact prompt and an exact session. Changing either (an edit, another target) takes
// the approval back; the dispatcher checks the binding again before anything is typed.
import { AGENTS, isAgentId } from "@shared/agents";
import { createHash } from "node:crypto";
import type { ModelProvider } from "@shared/agentModels";
import type { Json } from "../json";
import type { Turn } from "../claude/transcript";
import { REPORT_INSTRUCTION } from "./protocol";
import { cleanCommand, cpLen, cpSlice, squeeze } from "./text";

// Card states, in the order a card usually moves through them
export const WAITING = "waiting for the earlier step";   // a later step of a chain: its input isn't there yet
export const NEEDS_INPUT = "needs input";          // no project or no session yet: the note says what is needed
export const AWAITING = "awaiting approval";
export const SENDING = "sending";                  // approved: being checked and typed
export const STAGED = "staged";                    // typed into the session's input box, not submitted yet
export const SUBMITTED = "submitted";              // Enter sent; waiting to see the prompt in the session's record
export const RUNNING = "running in the background";   // a background run is working on it (no window)
export const ASKING = "waiting for your answer";   // a background run asks to run a command or change a file
export const DELIVERED = "delivered";              // the session recorded exactly this prompt
export const UNCERTAIN = "delivery uncertain";     // it may or may not have arrived: review before a retry
export const BLOCKED = "blocked";                  // nothing was sent, or the text is still in the box: the note says why
export const FAILED = "failed";
export const STATES = [WAITING, NEEDS_INPUT, AWAITING, SENDING, STAGED, SUBMITTED, RUNNING, ASKING, DELIVERED, UNCERTAIN,
  BLOCKED, FAILED];
export const APPROVABLE = [AWAITING, BLOCKED, FAILED];      // UNCERTAIN only with an explicit retry
export const IN_FLIGHT = [SENDING, STAGED, SUBMITTED, RUNNING, ASKING];

export const SECTIONS = ["goal", "changes", "constraints", "acceptance"] as const;
export const SECTION_TITLES = { goal: "Goal", changes: "Requested changes", constraints: "Constraints",
  acceptance: "Acceptance criteria" } as const;
export const MAX_ITEM = 600;       // characters per line item
export const MAX_ITEMS = 12;       // items per section
export const MAX_PROMPT = 6000;    // characters in the outgoing prompt (without an earlier step's answer and the rules)
export const MAX_INPUT = 12000;    // characters of an earlier step's answer attached to a later step

// How a chain (steps where one session's answer feeds the next) was approved
export const CHAIN_STEPS = "steps";   // each step's prompt still needs its own approval
export const CHAIN_AUTO = "auto";     // every step is sent as soon as the earlier one has answered
export const BACKGROUND = "background:";   // the id of a "session" that is a background run (no window): background:claude

/** The agents' short names, as cards and notes write them. */
export const agentLabel = (agent: string, fallback = agent): string => (isAgentId(agent) ? AGENTS[agent].short : fallback);

/** A live session a card can go to, and what must still be true when it is sent. */
export interface Target {
  sid: string;
  name: string;
  agent: string;         // claude / codex / grok
  pid: number | null;
  tty: string;           // the terminal it runs in
  root: string;          // the repository (or folder) it works in
  linked: boolean;       // its history is known, so delivery can be confirmed
}

export const isBackground = (t: Target | null | undefined): boolean => Boolean(t) && t!.sid.startsWith(BACKGROUND);

/** How a target is shown on a card. */
export function targetLabel(t: Target): string {
  if (isBackground(t)) return `${agentLabel(t.agent)} · in the background (no window)`;
  return `${agentLabel(t.agent)} · ${t.name} (${t.tty})`;
}

/** A run terminALL starts for the card in `root`, without a window, and that ends when it is done. */
export const backgroundTarget = (agent: string, root: string): Target =>
  ({ sid: BACKGROUND + agent, name: "background", agent, pid: null, tty: "", root, linked: true });

/** What makes a target the same session: the same id, process, window, provider and repository (what an
 *  approval is bound to). Its name and history link can change without making it another session. */
export const identity = (t: Target): string => `${t.sid}|${t.pid}|${t.tty}|${t.agent}|${t.root}`;

/** Every field the same (a session's name or history link changed: another value). */
export const sameTarget = (a: Target, b: Target): boolean => identity(a) === identity(b) && a.name === b.name && a.linked === b.linked;

/** A repository (or folder) the open sessions work in, and who can take a card there. */
export interface Project {
  name: string;
  root: string;
  sessions: Target[];      // open in terminALL's own terminals: the ones it can type into
  elsewhere: Target[];     // open in another app's terminal: known, but nothing can be sent to them
  nearby: Target[];        // sessions working in a folder that contains it
  background: Target[];    // the agents that can run here without a window
}

export type LogEntry = [ts: number, state: string, note: string];
export type RunLogEntry = [ts: number, kind: string, text: string];
/** A sub-agent a card's run started itself: its task, model and state, and its last steps. */
export interface RunSubAgent {
  id: string;
  task: string;
  model: string;
  effort: string;
  status: string;              // running, done or failed
  steps: string[];             // its last steps, oldest first
  count: number;               // all the steps it took
}

export const SUB_AGENTS = 12, SUB_STEPS = 4;   // sub-agents kept on a card, and steps kept of each

export interface RunApproval {
  id: string;
  kind: string;
  title: string;
  detail: string;
  command?: string;                  // the whole command, when the detail had to be cut (for the safety check)
  cwd?: string;                      // the folder the agent said the command runs in
  unfenced?: boolean;                // it asks to run outside the fence a step without you runs in
}

export class Card {
  project: string;                   // as the request named it; resolved to `root` by routing
  goal: string;
  changes: string[] = [];
  constraints: string[] = [];
  acceptance: string[] = [];
  assumptions: string[] = [];
  source = "";                       // the part of the user's request it came from
  rules = "";                        // added to every prompt (Settings › Supervisor), e.g. how to write commits
  agent = "";                        // "claude" / "codex" / "grok" when the request said which; "" for either
  chain = "";                        // cards of one chain share it ("" for a card on its own)
  step = 0;                          // 1, 2, … in its chain
  after = "";                        // the card whose answer this one needs
  chainMode = "";                    // "" until the chain is approved, then CHAIN_STEPS or CHAIN_AUTO
  chainRev = "";                     // the chain revision (chainRevision()) it was approved for
  input = "";                        // the earlier step's answer, attached verbatim (one line)
  inputFrom = "";                    // which session it came from
  inputCut = 0;                      // characters of the answer that didn't fit
  inputFile = "";                    // a file outside the project the step reads first (the agent's plan), with inputFrom
  root = "";
  workdir = "";                      // the worktree its background run works in ("" the project's own folder)
  ports = 0;                         // the first of the ports its run may use (portBlocks.ts; 0 for none)
  target: Target | null = null;
  choices: Target[] = [];            // sessions to pick from when there are several
  projects: Project[] = [];          // projects to pick from when the name didn't match
  state = NEEDS_INPUT;
  note = "";
  approved = "";                     // binding() of what was approved
  sendingText = "";                  // what is about to be typed (saved before typing, cleared after)
  sentText = "";                     // exactly what was typed
  sentAt = 0;
  sentBefore: number[] = [];         // times of prompts with the same text recorded before sending
  sentFloor = 0;                     // the session record's latest time just before sending (its own clock)
  log: LogEntry[] = [];
  owner = "";                        // the agent (missions) this card is a step of ("" for a card of the chat)
  round = 0;                         // which of that agent's rounds it is
  slot = "";                         // the agent's sub-agent that does it ("" for none)
  model = "";                        // the model an agent chose for this step, in the background ("" its default)
  effort = "";                       // how hard an agent's step thinks in the background ("" its default)
  only: string[] = [];               // session ids it may go to ([]: any): the slot's own session
  avoid: string[] = [];              // session ids it may not go to: other slots' sessions
  finished = 0;                      // a chain's last step: when its session's turn was seen over (saved, so a
                                     // finished chain stays finished after a restart or once the session closes)
  // a background run's (target isBackground): its own session id, its final answer, what it did and the
  // approvals it waits for
  runSession = "";
  resume = "";                       // the background session its run continues ("" a new one)
  runSubs: RunSubAgent[] = [];       // the sub-agents its run started itself, with their last steps
  runAnswer = "";
  stoppedAt = 0;                     // when you stopped its run (0: you didn't): it waits for you, also in auto mode
  // its run's requests denied in a row and in all, and why terminALL stopped the run ("" when it didn't; told to the
  // supervisor once). Not saved: a run ends with terminALL
  deniedInRow = 0;
  deniedInRun = 0;
  stopWhy = "";
  runLog: RunLogEntry[] = [];
  runApprovals: RunApproval[] = [];
  // what its run changed in the worktree: the snapshot taken before it started ({} when none was taken) and,
  // once it ended, the summary of the difference ({state: complete | unavailable | incomplete, ...}; {} while
  // it runs)
  runStart: Json = {};
  runChanges: Json = {};
  signIn: ModelProvider | "" = "";   // its run failed because this agent's sign-in is needed ("" for any other end)
  limited = false;                   // … or because this agent's plan is used up
  /** Why the chosen session can't take the card any more ("" while it can): it closed, or its id now names
   *  another process. Worked out again from the open sessions on every refresh, so it isn't saved. */
  targetLost = "";

  constructor(readonly id: string, project: string, goal: string) {
    this.project = project;
    this.goal = goal;
  }

  prompt(): string {
    return render(this);
  }

  binding(): string {
    const who = (this.target ? identity(this.target) : "") + (this.workdir ? `|${this.workdir}` : "");
    return createHash("sha256").update(`${this.prompt()}\n${who}`).digest("hex");
  }

  setState(state: string, note: string, now: number): void {
    this.state = state;
    this.note = note;
    this.log = [...this.log, [now, state, note] as LogEntry].slice(-30);
  }
}

/** The folder a card's background run works in. */
export const workFolder = (card: Card): string => card.workdir || card.target?.root || card.root;

/** One line of plain text: whatever could press keys is dropped (the prompt is typed into a terminal). */
export function one(text: unknown): string {
  return cpSlice(cleanCommand(String(text || "")), 0, MAX_ITEM);
}

const items = (list: readonly unknown[]): string[] => list.map(one).filter(Boolean).slice(0, MAX_ITEMS);

export interface CardParts {
  changes?: readonly unknown[];
  constraints?: readonly unknown[];
  acceptance?: readonly unknown[];
  assumptions?: readonly unknown[];
  source?: string;
}

/** A new card, its text made safe to type. `id` comes from the chat's CardIds. */
export function newCard(id: string, project: string, goal: string, parts: CardParts = {}): Card {
  const card = new Card(id, cpSlice(one(project), 0, 80), one(goal));
  card.changes = items(parts.changes ?? []);
  card.constraints = items(parts.constraints ?? []);
  card.acceptance = items(parts.acceptance ?? []);
  card.assumptions = items(parts.assumptions ?? []);
  card.source = one(parts.source ?? "");
  return card;
}

/** Hands out card ids ("card-1", "card-2", …), always after the ones already in use. */
export class CardIds {
  private n = 1;

  next(): string {
    return `card-${this.n++}`;
  }

  /** New ids come after these cards' (restored ones). */
  passing(cards: readonly { id: string }[]): void {
    let top = 0;
    for (const c of cards) {
      const tail = c.id.split("-").pop() ?? "";
      if (/^\d+$/.test(tail)) top = Math.max(top, Number(tail));
    }
    this.n = Math.max(top + 1, this.n);
  }
}

/** The exact text that is typed into the session. The send path takes one line, so the sections follow each
 *  other on a single line, each list numbered. */
export function render(card: Card): string {
  const parts = [`[${card.project || "project"}]`, `Goal: ${card.goal}`];
  for (const key of ["changes", "constraints", "acceptance"] as const) {
    const list = card[key];
    if (list.length) parts.push(`${SECTION_TITLES[key]}: ${list.map((x, n) => `(${n + 1}) ${x}`).join(" ")}`);
  }
  let text = cpSlice(cleanCommand(parts.join(" ")), 0, MAX_PROMPT);
  if (card.inputFile) {
    text += ` Before you start, read the file ${card.inputFile} in full: it holds ${card.inputFrom}. Say in your report's `
      + "summary that you read it.";
  } else if (card.input) {   // capped when it was attached, so the rules after it are never cut off
    const cut = card.inputCut ? ` [its first ${card.inputCut} characters were cut; they are in that session]` : "";
    text += ` Result of the earlier step (${card.inputFrom})${cut}: ${card.input}`;
  }
  if (card.owner) text += " " + REPORT_INSTRUCTION;   // an agent's step: the worker answers with a report
  if (card.rules) text += ` Rules: ${card.rules}`;
  return text;
}

/** Applies edited sections (goal: text, the others: lists of lines). Returns the names it rejected. */
export function edit(card: Card, fields: Json, now: number): string[] {
  const problems: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (key === "goal" && typeof value === "string") {
      card.goal = one(value);
    } else if ((key === "changes" || key === "constraints" || key === "acceptance") && Array.isArray(value)
      && value.every((x) => typeof x === "string")) {
      card[key] = items(value);
    } else {
      problems.push(key);
    }
  }
  unapprove(card, now);
  return problems;
}

const settled = (card: Card): boolean => IN_FLIGHT.includes(card.state) || card.state === DELIVERED;

/** An edit or a new target takes an approval back (a card that is already on its way is left alone). */
export function unapprove(card: Card, now: number): void {
  if (settled(card)) return;
  card.approved = "";
  check(card, now);
}

/** Where the session recorded this card's prompt: the index in its turns, and whether it is ambiguous. Only a
 *  prompt with the sent text that wasn't in the record before sending counts; two such prompts (a retry, say)
 *  are ambiguous and resolve nothing. */
export function findPrompt(card: Card, turns: readonly Turn[]): { index: number | null; ambiguous: boolean } {
  const want = squeeze(card.sentText || "");
  if (!want) return { index: null, ambiguous: false };
  const before = new Set(card.sentBefore);
  const hits: number[] = [];
  turns.forEach((t, i) => {
    if (t.role === "user" && t.ts >= card.sentFloor - 1 && !before.has(t.ts) && squeeze(t.text) === want) hits.push(i);
  });
  if (hits.length > 1) return { index: null, ambiguous: true };
  return { index: hits.length ? hits[0] : null, ambiguous: false };
}

/** What a chain's approval covers, as one hash: every step's text, what it waits for, the rules line and the
 *  exact session it goes to. Answers attached later are not part of it. */
export function chainRevision(cards: readonly Card[]): string {
  const parts = [...cards].sort((a, b) => a.step - b.step).map((c) => [
    String(c.step), c.after, c.agent, c.goal, c.changes.join("\x1e"), c.constraints.join("\x1e"),
    c.acceptance.join("\x1e"), c.rules, c.target ? identity(c.target) : "",
  ].join("\x1f"));
  return createHash("sha256").update(parts.join("\x1d")).digest("hex").slice(0, 16);
}

/** Attaches an earlier step's answer: one line, nothing that could press keys, capped. A long answer keeps its
 *  end: a session narrates first and gives its report or plan last. */
export function attach(card: Card, answer: string, source: string): void {
  const text = cleanCommand(answer);
  card.input = cpSlice(text, -MAX_INPUT);
  card.inputCut = Math.max(0, cpLen(text) - MAX_INPUT);
  card.inputFrom = source;
  card.approved = "";
}

/** What an approvable card's note says about its session. */
function awaitingNote(card: Card, t: Target): string {
  if (card.sentText && isBackground(t)) {
    return "This card ran in the background before, and may have changed the project already. Check it, "
      + "then run it again with Retry.";
  }
  if (card.sentText) {
    return "This card was typed into its session before. Check the session (/focus), then send it again with Retry.";
  }
  if (isBackground(t)) {
    return `No window: terminALL starts ${agentLabel(t.agent)} in the background in ${card.project || "the project"} `
      + "with this prompt. Its progress, and every command or file change it asks to make, show here for you to allow "
      + "or deny; it ends by itself when done.";
  }
  if (t.linked) return "";
  if (t.agent === "codex") {
    return "This Codex window isn't linked to its history yet. terminALL looks for the prompt in its record after "
      + "sending; if it can't link the window, delivery stays unconfirmed.";
  }
  return "This session has no transcript yet; terminALL looks for the prompt in it after sending.";
}

/** Sets a card that isn't on its way to WAITING, NEEDS_INPUT or AWAITING, with what is missing. */
export function check(card: Card, now: number): void {
  if (settled(card)) return;
  if (card.after && !card.input) {           // every path that could make it approvable passes here
    const note = card.state === WAITING && card.note ? card.note
      : `Step ${card.step} is sent after step ${card.step - 1} has answered: its answer is attached here.`;
    card.setState(WAITING, note, now);
  } else if (!card.goal) {
    card.setState(NEEDS_INPUT, "Write the goal.", now);
  } else if (!card.root) {
    card.setState(NEEDS_INPUT, `Choose the project for “${card.project || card.source}”.`, now);
  } else if (!card.target) {
    card.setState(NEEDS_INPUT, card.state === NEEDS_INPUT && card.note ? card.note : "Choose a session.", now);
  } else if (card.targetLost && !card.sentText) {      // a typed card keeps its session and its retry
    card.setState(NEEDS_INPUT, card.targetLost, now);
  } else {
    card.setState(AWAITING, awaitingNote(card, card.target), now);
  }
}
