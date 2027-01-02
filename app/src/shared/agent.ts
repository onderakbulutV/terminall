// Agents as the window sees them: the same JSON shapes terminALL's Python window got from
// its bridge (agent_view, the state's "agent" summary, and every agent_* / agents_* call's answer). The core makes
// them (core/agent/chatView.ts, supervisorView.ts); the window can't import the core, so the types live here.
// Times are seconds since the epoch; "time" fields are already formatted ("14:05", "14:05:09", "13 Dec 14:05").
import type { AgentId } from "./agents";
import type { SignInNeeded } from "./agentAccounts";
import type { NotesSaved, NotesText, ProjectNotesRow } from "./projectNotes";

// ---------------------------------------------------------------------------- task cards
/** A session shown in a card's selector, with what tells two alike apart. */
export interface AgentTargetView {
  sid: string;
  name: string;
  provider: string;            // "Claude" / "Codex"
  tty: string;
  folder: string;              // its folder, "~" for the home folder
  linked: boolean;             // its history is known, so delivery can be confirmed
  label: string;               // "Claude · terminall-7 (ttys001)", plus " · ~/code" for a session in a folder above
}

/** The card's chosen session, and whether it can still take the card. */
export interface AgentChosenTarget extends AgentTargetView {
  available: boolean;
  lost: string;                // why it can't any more ("" while it can)
}

/** How a sent card's session (or background run) is getting on. */
export interface AgentProgress {
  status: string;              // the session's status ("working", "idle", "closed"…) or the card's state for a run
  doing: string;
  replies: number;
  last: string;                // its latest reply, on one line
}

/** What a background run asks to do, for you to allow or deny. */
export interface AgentRunApproval {
  id: string;
  kind: string;                // "command", "file change", or the tool's name
  title: string;
  detail: string;
}

/** A sub-agent a step's run started itself: its task, model and effort ("" when not known), its state, and its last
 *  steps of `count` in all. */
export interface AgentSubAgent {
  id: string;
  task: string;
  model: string;
  effort: string;
  status: string;
  steps: string[];
  count: number;
}

export interface AgentRunLogLine {
  time: string;                // "14:05:09"
  kind: string;                // activity, message, asks, allowed, denied
  text: string;
}

export interface AgentCardLogLine {
  time: string;
  state: string;
  note: string;
}

export interface AgentRunFile {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed" | "copied" | "reverted";
  old: string | null;
  committed: boolean;
  uncommitted: boolean;
}

/** What a background run changed in the worktree, once it ended. */
export type AgentRunChanges =
  | {
    state: "complete";
    commits: { hash: string; subject: string }[];
    files: AgentRunFile[];
    moreCommits: number;
    moreFiles: number;
    ambiguous: string;
    partial: boolean;
    startBranch: string;
    endBranch: string;
    startHead: string;
    endHead: string;
    mixed: string[];           // why the list may hold more than the run's own work
  }
  | { state: "unavailable" | "incomplete"; reason: string };

/** One task card (Python's _card_json). */
export interface AgentCard {
  id: string;
  project: string;
  root: string;                // its folder, "~" for the home folder ("" before a project is chosen)
  goal: string;
  changes: string[];
  constraints: string[];
  acceptance: string[];
  assumptions: string[];
  source: string;
  target: AgentChosenTarget | null;
  choices: AgentTargetView[];
  retargetable: boolean;
  sessionHint: string;         // what to do when no session can take it ("" when one can)
  projects: { root: string; label: string }[];   // to choose from when the name didn't match
  state: string;               // one of the card states ("awaiting approval", "delivered"…)
  note: string;
  prompt: string;              // the exact text that is typed
  sent: string;                // what was typed ("" before)
  agent: string;               // "Claude" / "Codex" when the request named one
  chain: string;
  step: number;
  steps: number;
  chainMode: "" | "steps" | "auto";
  chainRevision: string;
  input: string;
  inputFrom: string;
  inputCut: number;
  approvable: boolean;
  retry: boolean;
  editable: boolean;
  removable: boolean;
  owner: string;               // the agent it is a step of ("" for a card of the chat)
  round: number;
  slot: string;
  progress: AgentProgress | null;
  background: boolean;
  running: boolean;
  stopping: boolean;
  cleanupIncomplete: boolean;
  cleanupUnverified: boolean;
  approvals: AgentRunApproval[];
  runLog: AgentRunLogLine[];
  /** The sub-agents its run started itself, with their last steps. */
  subAgents: AgentSubAgent[];
  answer: string;
  runChanges: AgentRunChanges | null;
  log: AgentCardLogLine[];
  /** Its background run failed because that agent's sign-in is needed (null otherwise, and once it is retried). */
  signIn: SignInNeeded | null;
}

/** A chain for the Ongoing and Completed tabs (Python's _chain_json). */
export interface AgentChain {
  id: string;
  title: string;
  route: string;               // "mobile-app (Codex) → terminall (Claude)"
  cards: string[];
  steps: number;
  status: "ongoing" | "completed";
  reason: string;
  removable: boolean;
  step: number;
}

/** Why approvals are paused: a chain is under way. */
export interface AgentPaused {
  chain: string;
  step: number;
  steps: number;
  reason: string;
}

export interface AgentRequest {
  ts: number;
  time: string;                // "14:05"
  text: string;
  questions: string[];
  error: string;
  /** Drafting failed because the drafting agent's sign-in is needed. */
  signIn: SignInNeeded | null;
}

/** How a request the window sent (by its id) ended. */
export interface AgentDrafted {
  ok: boolean;
  error: string;
  signIn?: SignInNeeded;
}

// ---------------------------------------------------------------------------- agents
/** One envelope of an agent's log, as the page shows it. `body` is the protocol's own shape. */
export interface AgentMessage {
  key: string;
  type: "brief" | "report" | "decision" | "note";
  from: string;                // supervisor, worker, you, terminall
  to: string;
  round: number;
  time: string;                // "14:05:09"
  body: Record<string, unknown>;
  raw: string;                 // the whole envelope as indented JSON
}

export interface AgentCriterion {
  criterion: string;
  met: boolean;
  evidence: string;
}

export interface AgentSlotView {
  id: string;
  label: string;
  /** Who did its last step and has its session, "" when nobody has yet. */
  worker: AgentId | "";
  readOnly: boolean;
  keepsPlan: boolean;
  session: string;             // the session it is bound to ("" for none yet)
  spare: boolean;              // one of several the agent may have, which it hasn't needed yet
}

/** One agent (Python's Agents.view()). */
/** How an agent's steps go: each waits for you, the plan waits for you and then it goes on by itself, or it goes on
 *  by itself. */
export type AgentMode = "ask" | "plan" | "auto";
/** What an agent that works on its own may do on GitHub without asking: nothing, push its branch and open a pull request,
 *  or merge that too. */
export type AgentGithub = "ask" | "pull" | "merge";
export const AGENT_GITHUB: readonly AgentGithub[] = ["ask", "pull", "merge"];

export interface AgentMission {
  id: string;
  name: string;
  role: string;
  goal: string;
  criteria: string[];
  constraints: string[];
  projects: string[];
  agents: string[];
  mode: AgentMode;
  github: AgentGithub;
  /** It acts on its own now: in auto mode, or once you approved its plan. */
  auto: boolean;
  /** In "approve the plan" mode, its plan still waits for you (its next building step approves it). */
  planPending: boolean;
  rounds: number;
  limit: number;
  round: number;
  state: string;               // planning the next step, step under way, waiting for you to approve the step, waiting for a plan to start over, needs you…
  note: string;
  paused: boolean;
  thinking: boolean;
  supervisor: string;
  card: string;                // its current step's card ("" for none)
  held: { id: string; why: string }[];      // requests auto mode left for you
  created: string;             // "13 Dec 14:05"
  over: boolean;
  active: boolean;
  canReply: boolean;
  /** Its step runs in the background now: your words go into it while it works (agentsSteer). */
  steerable: boolean;
  removable: boolean;
  criteriaMet: AgentCriterion[];
  kind: string;
  kindLabel: string;
  branch: string;
  instructions: string;
  slots: AgentSlotView[];
  plan: { round: number; chars: number; cut: number } | null;
  phases: string[];
  phase: number;
  messages: AgentMessage[];
  /** A sign-in is needed: the supervisor's (it couldn't decide), else the current step's worker's (its run failed). */
  signIn: SignInNeeded | null;
  /** Its work can be pushed and opened as a pull request now (it is done and has a branch, and none is open yet). */
  deliverable: boolean;
  /** Its pull request, once delivered. */
  pull: AgentPull | null;
  /** terminALL is pushing, reading or merging its pull request now. */
  pullBusy: boolean;
  /** Why Merge can't be used now ("" when it can). */
  pullMergeWhy: string;
  /** The read-only helpers of its latest round. */
  helpers: AgentHelper[];
  /** Its round's steps that run side by side (null while there are none to show). */
  lanes: AgentLanes | null;
}

export interface AgentLanes {
  round: number;
  /** What terminALL does with their work once they have all ended ("" before). */
  joining: string;
  lanes: AgentLane[];
}

/** One of an agent's steps that run side by side, in a worktree of its own. */
export interface AgentLane {
  id: string;                  // the step's id
  slot: string;
  label: string;
  card: string;                // its step's card ("" until its worktree is there)
  /** ready: done, its work isn't in the project yet; joined: it is; outside: it changed files it didn't name. */
  state: "starting" | "working" | "settling" | "ready" | "joined" | "unchanged" | "outside" | "failed" | "stopped";
  note: string;
  goal: string;
  worker: string;              // "Claude Code"
  model: string;               // "" for its worker's own
  effort: string;
  writes: string[];            // the files and folders it may change
  folder: string;              // its worktree's name
  branch: string;
  kept: boolean;               // what it did is only in its worktree
  held: { id: string; why: string }[];     // requests auto mode left for you
}

/** A read-only helper of an agent's round, running beside its step. */
export interface AgentHelper {
  round: number;
  slot: string;
  label: string;
  worker: AgentId;
  goal: string;
  state: "starting" | "running" | "done" | "failed";
  note: string;
}

/** The fixes terminALL pushes while it watches an agent's pull request. */
export const PULL_MAX_FIXES = 3;

/** An agent's pull request on GitHub, as terminALL last read it. */
export interface AgentPull {
  project: string;             // the project folder its branch was pushed from
  slug: string;                // "owner/name"
  number: number;
  url: string;
  branch: string;
  base: string;
  pushed: string;              // the commit terminALL pushed
  head: string;                // the commit GitHub says the branch is at
  state: "open" | "merged" | "closed";
  draft: boolean;
  checks: "passing" | "failing" | "pending" | "none";
  failing: string[];           // the checks that fail, by name
  review: string;              // "approved", "changes requested", "review required" or ""
  mergeable: "yes" | "no" | "unknown";
  blocked: string;             // why GitHub won't merge it now ("" when it would, or doesn't say)
  approvals: number;           // approving reviews the base branch's rules ask for
  rebase: boolean;             // the base branch's rules allow a rebase merge
  checkedAt: number;           // when terminALL last read it (seconds; 0 never)
  problem: string;             // why the last read failed ("" when it didn't)
  watch: number;               // terminALL watches it until then (seconds; 0 not watching)
  fixes: number;               // fixes terminALL pushed while watching
  fixing: string;              // what the agent is fixing now ("checks", "comments", "conflicts"; "" nothing)
  fixReady: boolean;           // the agent committed a fix that waits for you to push it
  sent: string[];              // what was sent to the agent already ("checks:<commit>", "thread:<id>")
  ignored: number;             // review comments not sent to the agent: their authors can't write to the repository
}

/** What delivering an agent's branch would push and open, for you to read before you do it. */
export interface AgentDeliveryDraft {
  project: string;             // its folder
  projectName: string;
  slug: string;
  branch: string;
  base: string;
  commits: { sha: string; subject: string }[];
  title: string;
  body: string;
  /** What stops it: sensitive content or broken commit rules, one line each (it can't be delivered while there are any). */
  problems: string[];
  /** What you should know first (the base branch needs a review you can't give yourself). */
  notes: string[];
}

/** The Create an agent form as the supervisor filled it in from a description. */
export interface AgentForm {
  name: string;
  role: string;
  goal: string;
  criteria: string[];
  constraints: string[];
  projects: string[];          // folders of the open projects
  agents: string[];
  rounds: number;
}

export interface AgentDescribed {
  done: boolean;
  ok: boolean;
  form: AgentForm | null;
  questions: string[];
  error: string;
  signIn?: SignInNeeded;
}

/** An agent type as saved and shown (snake_case, as Python saves it), with how many sessions of each kind. */
export interface AgentTypeView {
  id: string;
  name: string;
  description: string;
  instructions: string;
  sub_agents: { id: string; label: string; worker: AgentId; instructions: string; read_only: boolean;
    keeps_plan: boolean; up_to?: number }[];
  checks: string[];
  max_steps: number;
  one_project: boolean;
  one_branch: boolean;
  builtin: boolean;
  sessions: Partial<Record<AgentId, number>>;
}

export interface AgentProjectChoice {
  root: string;
  name: string;
  label: string;               // "terminall — ~/code/terminall"
}

// ---------------------------------------------------------------------------- the whole view
interface AgentViewBase {
  enabled: boolean;
  provider: string;            // fake, claude-code, codex
  providerLabel: string;
  model: string;               // "" unless the provider takes one
  demo: boolean;
}

/** Agents while they are on. */
export interface AgentViewOn extends AgentViewBase {
  enabled: true;
  cards: AgentCard[];
  paused: AgentPaused | null;
  agents: AgentMission[];
  described: Record<string, AgentDescribed>;
  supervisor: string;
  agentTypes: AgentTypeView[];
  maxInstructions: number;
  agentTypesSaved: boolean;
  agentProjects: AgentProjectChoice[];
  /** Every project with what it has in Notes. */
  notes: ProjectNotesRow[];
}

/** The window's agent sheet (Python's agent_view): only the provider while the chat is off. */
export type AgentView = (AgentViewBase & { enabled: false }) | AgentViewOn;

/** For the status bar, in the dashboard state every second (null while agents are off). */
export interface AgentSummary {
  runs: number;
  asking: number;
  /** How many agents wait for you (Agents' badge). */
  waiting: number;
  /** How many notes Ally suggests (Notes' badge). */
  notes: number;
}

/** A message for the window to show for a few seconds (Python's notices). */
export interface AgentNotice {
  title: string;
  message: string;
  severity: "information" | "warning" | "error";
  timeout: number;             // seconds
  /** What it tells is that this agent's sign-in is needed. */
  signIn?: SignInNeeded;
}

// ---------------------------------------------------------------------------- the calls
export type Failed = { error: string };
export type Ok = { ok: true };

/** Every call the window makes: its arguments and its answer (Python's bridge methods). */
export interface AgentActions {
  agentEdit: { args: { cardId: string; fields: Record<string, unknown> }; result: { ok: true; rejected: string[] } | Failed };
  agentProject: { args: { cardId: string; root: string }; result: Ok | Failed };
  agentTarget: { args: { cardId: string; sid: string }; result: Ok | Failed };
  agentRemove: { args: { cardId: string }; result: { ok: true; removed: number } | Failed };
  agentApprove: { args: { cardId: string; prompt: string; sid: string; retry: boolean }; result: Ok | Failed };
  agentRunAnswer: { args: { cardId: string; approvalId: string; allow: boolean }; result: Ok | Failed };
  agentRunStop: { args: { cardId: string }; result: Ok | Failed };
  agentsDescribe: { args: { text: string }; result: { started: true; id: string } | Failed };
  agentsCreate: { args: { data: Record<string, unknown> }; result: { ok: true; id: string } | Failed };
  agentsReply: { args: { id: string; text: string }; result: Ok | Failed };
  agentsSteer: { args: { id: string; text: string }; result: Ok | Failed };
  agentsPause: { args: { id: string; paused: boolean }; result: Ok | Failed };
  agentsMode: { args: { id: string; mode: AgentMode }; result: Ok | Failed };
  agentsGithub: { args: { id: string; github: AgentGithub }; result: Ok | Failed };
  /** What this project would make Claude Code or Codex run by itself and you haven't allowed; `allow`: the keys of the
   *  ones you do. */
  agentsProject: { args: { root: string; allow: string[] }; result: { ok: true; commands: { key: string; agent: string; text: string }[] } | Failed };
  agentsStop: { args: { id: string }; result: Ok | Failed };
  /** `kept`: the local branches that still hold work of it that is only there, or not committed in the project yet. */
  agentsRemove: { args: { id: string }; result: { ok: true; removed: number; kept?: string[] } | Failed };
  agentTypeSave: { args: { data: Record<string, unknown> }; result: { ok: true; id: string; warning?: string } | Failed };
  agentTypeDelete: { args: { id: string }; result: Ok | Failed };
  /** What delivering an agent's branch would push and open (nothing is pushed). */
  agentsPullDraft: { args: { id: string }; result: { draft: AgentDeliveryDraft } | Failed };
  /** Pushes an agent's branch (never with force) and opens a draft pull request with this title and description. */
  agentsDeliver: { args: { id: string; title: string; body: string }; result: { ok: true; number: number; notes: string[] } | Failed };
  agentsPullRefresh: { args: { id: string }; result: Ok | Failed };
  agentsPullReady: { args: { id: string }; result: Ok | Failed };
  /** Merges an agent's pull request with a rebase, only while its branch is at the commit terminALL pushed. */
  agentsPullMerge: { args: { id: string }; result: Ok | Failed };
  /** Watches an agent's pull request for a while: failing checks and review comments go to the agent, and its fixes are pushed. */
  agentsPullWatch: { args: { id: string; on: boolean }; result: Ok | Failed };
  agentsPullPushFix: { args: { id: string }; result: Ok | Failed };
  agentsPullFixConflicts: { args: { id: string }; result: Ok | Failed };
  agentsPullRerun: { args: { id: string }; result: Ok | Failed };
  /** A project's notes (`root`: one of the view's `notes`). */
  agentsNotes: { args: { root: string }; result: NotesText | Failed };
  agentsNotesSave: { args: { root: string; text: string; version: string; force: boolean }; result: NotesSaved | Failed };
  /** Puts a suggested note into its project's notes, as `text` says it now ("" as it was suggested). */
  agentsNoteKeep: { args: { id: string; note: string; text: string }; result: Ok | Failed };
  agentsNoteDismiss: { args: { id: string; note: string }; result: Ok | Failed };
}

export type AgentActionKind = keyof AgentActions;
export type AgentActionArgs<K extends AgentActionKind> = AgentActions[K]["args"];
export type AgentActionResult<K extends AgentActionKind> = AgentActions[K]["result"];

/** The planner's latest plan of an agent, in full (asked for when it is opened). */
export type AgentPlanText = { text: string; round: number; cut: number } | Failed;

export const AgentChannel = { action: "agent:action" } as const;

/** Every call's name, for the preload to make one method each. */
export const AGENT_ACTIONS: readonly AgentActionKind[] = [
  "agentEdit", "agentProject", "agentTarget", "agentRemove", "agentApprove", "agentRunAnswer", "agentRunStop",
  "agentsDescribe", "agentsCreate", "agentsReply", "agentsSteer", "agentsPause", "agentsMode", "agentsGithub", "agentsProject", "agentsStop", "agentsRemove", "agentTypeSave",
  "agentTypeDelete", "agentsPullDraft", "agentsDeliver", "agentsPullRefresh", "agentsPullReady", "agentsPullMerge",
  "agentsPullWatch", "agentsPullPushFix", "agentsPullFixConflicts", "agentsPullRerun",
  "agentsNotes", "agentsNotesSave", "agentsNoteKeep", "agentsNoteDismiss",
];

/** window.terminall.agent: one method per call, named as Python's bridge (agent_draft → agentDraft). The sheet's
 *  view and an agent's plan are queries (queries.query("agentView") / ("agentPlan")). */
export type AgentApi = {
  [K in AgentActionKind]: (args: AgentActionArgs<K>) => Promise<AgentActionResult<K>>;
};
