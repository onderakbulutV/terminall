// Questions the window asks the dashboard when it needs them (a view opens), rather than every second. Each
// query names its arguments and its answer here, so both sides agree on the shapes. The answers' types live in
// shared/ (the window can't import the core).
import type { FileContent, FileList, FileRef, FileSaved } from "./files";
import type { AgentPlanText, AgentView } from "./agent";
import type { ChangesArgs, ChangesView, ChangeView } from "./changes";
import type { BranchList, GitReposView } from "./git";
import type { AgentAccount } from "./agentAccounts";
import type { ModelProvider, ProviderModels } from "./agentModels";
import type { GitHubStatus, MergeMethod, NewPull, PullDetail, PullDiff, PullsView } from "./github";
import type { OpenNow, RowInfo } from "./openNow";
import type { AnswerOutcome, AnswerRequest, AskedQuestion, PreparedAnswer } from "./questions";
import type { TagAssignment, TagChange, TagRoster } from "./tags";
import type { Timeline, TimelineArgs } from "./timeline";
import type { WorkspaceWorktreeArgs, WorkspaceWorktreeOutcome, WorkspaceWorktreeStart, WorktreeCreateArgs, WorktreeOutcome,
  WorktreeRemoveCheck, WorktreeRemoveOutcome, WorktreeStart } from "./worktree";

export interface ReplyTurn {
  role: "you" | "claude";
  time: string;    // "14:05", local time
  text: string;
}

/** The session a replies view writes to: its reply field types into it only while it runs in the app's terminal. */
export interface ReplyTarget {
  sid: string;
  name: string;
  /** "Claude" or "Codex". */
  provider: string;
  tty: string;
  live: boolean;
  /** The app's terminal it runs in; null when it runs elsewhere or is closed. */
  terminal: string | null;
}

/** A session's latest messages, oldest first. */
export interface Replies {
  title: string;
  agent: string;
  sub: string;
  working: boolean;
  turns: ReplyTurn[];
  target: ReplyTarget;
}

/** Two rows side by side (the compare view): each side's answer, or null when that row has none. */
export interface Pair<T> {
  left: T;
  right: T;
}

/** What terminALL typed into a session from the window, for the live feed: "dash" typed, "enter" submitted. */
export interface SentNote {
  sid: string;
  kind: "dash" | "enter";
  text: string;
}

/** One step of a session followed as a chat: what you wrote, what the agent wrote, a tool it used. */
export type FollowItem =
  | { kind: "you" | "reply"; id: string; text: string }
  /** It thought before its next step (what it thought isn't written down). */
  | { kind: "thought"; id: string; seconds: number }
  | { kind: "tool"; id: string; tool: string; summary: string; status: "running" | "done" | "error"; output: string };

/** A session followed as a chat, from its transcript: its steps, oldest first, and what it is doing now. */
export interface Followed {
  /** working: on your request; waiting: for your answer in its terminal; idle: your turn. */
  now: "working" | "waiting" | "idle";
  /** What it is doing, in one line ("thinking…", "Bash: npm test"); "" when idle. */
  doing: string;
  items: FollowItem[];
}

/** Every query: its arguments and its answer. A view adds its own here. */
export interface Queries {
  replies: { args: { sid: string }; result: Replies | null };
  /** A session followed as a chat beside its terminal (null when it isn't listed). */
  follow: { args: { sid: string }; result: Followed | null };
  /** The compare view: two rows' replies, and their git changes (the files of both open with "change"). */
  compareReplies: { args: { left: string | null; right: string | null }; result: Pair<Replies | null> };
  compareChanges: { args: { left: string | null; right: string | null }; result: Pair<ChangesView> };
  /** The message field or the replies view typed into a session: a line in the live feed and the timeline. */
  noteSent: { args: SentNote; result: { noted: boolean } };
  /** Settings › Tags: the tags, and which sessions have which. The others change them. */
  tags: { args: { includeClosed: boolean }; result: TagRoster };
  tagCreate: { args: { name: string }; result: TagChange };
  tagRename: { args: { id: string; name: string }; result: TagChange };
  tagDelete: { args: { id: string }; result: TagChange };
  /** Sets a session's whole list of tags; `owner` is the one the roster gave for it. */
  tagAssign: { args: { sid: string; owner: string; ids: string[] }; result: TagAssignment };
  row: { args: { sid: string }; result: RowInfo | null };
  openNow: { args: Record<string, never>; result: OpenNow };
  worktreeStart: { args: { sid: string }; result: WorktreeStart };
  /** Closes an open session: its agent's process ends, its conversation is kept. */
  closeSession: { args: { sid: string }; result: { closed: boolean; error: string } };
  /** The Git panel: the repositories of your workspaces and sessions, with their branches and changes. */
  gitRepos: { args: Record<string, never>; result: GitReposView };
  /** One changed file of a repository in the Git panel (by the repository's id), as a diff. */
  gitFile: { args: { repo: string; path: string }; result: ChangeView };
  /** A repository's branches, for the branch picker. */
  gitBranches: { args: { repo: string }; result: BranchList };
  /** Stages or unstages some of a repository's changed files (paths as the panel listed them). */
  gitStage: { args: { repo: string; files: string[]; staged: boolean }; result: { done: boolean } };
  /** Commits what is staged (everything, when `all`) with the message (its first line the summary), then pushes or
   *  syncs (pull, then push) when asked. */
  gitCommit: { args: { repo: string; message: string; all: boolean; then: "none" | "push" | "sync" }; result: { hash: string } };
  /** Switches to a branch, or creates one from the current commit (`create`). */
  gitBranch: { args: { repo: string; branch: string; create: boolean }; result: { done: boolean } };
  /** Fetches, pulls (fast-forward only), pushes, or syncs (pull, then push) the current branch. */
  gitSync: { args: { repo: string; action: "fetch" | "pull" | "push" | "sync" }; result: { done: boolean } };
  /** Opens a pull request from `head` into `base` (`head` is pushed first, so GitHub has its newest commits). */
  githubCreatePull: { args: { repo: string } & NewPull; result: { number: number } };
  /** Each coding agent's sign-in. */
  agentAccounts: { args: Record<string, never>; result: AgentAccount[] };
  /** GitHub CLI's sign-in (asked again after a minute, or at once when `fresh`). */
  githubStatus: { args: { fresh?: boolean }; result: GitHubStatus };
  /** A repository's open and recently merged pull requests. */
  githubPulls: { args: { repo: string; fresh?: boolean }; result: PullsView };
  githubPull: { args: { repo: string; number: number }; result: PullDetail };
  githubPullDiff: { args: { repo: string; number: number }; result: PullDiff };
  /** Merges an open pull request on GitHub (asked in the window first). */
  githubMerge: { args: { repo: string; number: number; method: MergeMethod }; result: { merged: boolean } };
  worktreeCreate: { args: WorktreeCreateArgs; result: WorktreeOutcome };
  worktreeStartIn: { args: { workspace: string; folder: string }; result: WorkspaceWorktreeStart };
  worktreeCreateIn: { args: WorkspaceWorktreeArgs; result: WorkspaceWorktreeOutcome };
  worktreeRemoveCheck: { args: { workspace: string; path: string }; result: WorktreeRemoveCheck };
  worktreeRemove: { args: { workspace: string; path: string }; result: WorktreeRemoveOutcome };
  filesList: { args: FileRef; result: FileList };
  /** The files whose name (or path, with a "/") matches, best first; those in `near` win a tie. */
  filesFind: { args: { query: string; near: string }; result: FileRef[] };
  fileRead: { args: FileRef; result: FileContent };
  fileSave: { args: FileRef & { text: string; eol: "\n" | "\r\n"; version: string; force: boolean }; result: FileSaved };
  timeline: { args: TimelineArgs; result: Timeline };
  /** The git changes view: a list of changed files, then one of them by the id the list gave it. */
  changes: { args: ChangesArgs; result: ChangesView };
  change: { args: { id: string }; result: ChangeView };
  /** The answer view: the question a session shows. The main process answers it with the other two. */
  question: { args: { sid: string }; result: AskedQuestion };
  answerInput: { args: AnswerRequest; result: PreparedAnswer };
  answerResult: { args: AnswerRequest; result: AnswerOutcome };
  /** Agents' sheet (polled while it is open), and an agent's plan in full (asked when opened). */
  agentView: { args: Record<string, never>; result: AgentView };
  agentPlan: { args: { id: string }; result: AgentPlanText };
  /** Whether an approved task card is being typed into this session now (a message typed by hand waits). */
  agentBusy: { args: { sid: string }; result: { busy: boolean } };
  /** The models each coding agent's CLI lists, from the shared catalog (a first discovery can take a few seconds). */
  agentModels: { args: Record<string, never>; result: Record<ModelProvider, ProviderModels> };
}

export type QueryKind = keyof Queries;
export type QueryArgs<K extends QueryKind> = Queries[K]["args"];
export type QueryResult<K extends QueryKind> = Queries[K]["result"];

/** What a query returns over the wire: its answer, or why there is none. */
export type QueryReply<K extends QueryKind> = { ok: true; result: QueryResult<K> } | { ok: false; error: string };

export const QueryChannel = "dashboard:query";

export interface QueryApi {
  query<K extends QueryKind>(kind: K, args: QueryArgs<K>): Promise<QueryReply<K>>;
}
