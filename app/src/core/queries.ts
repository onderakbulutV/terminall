// The dashboard thread's answers to the window's queries (shared/queries.ts), one handler per kind.
import type { QueryArgs, QueryKind, QueryReply, QueryResult, Replies } from "@shared/queries";
import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentService } from "./agent/agentService";
import type { Dashboard } from "./dashboard";
import type { SessionTags } from "./tags/sessionTags";
import { agentHandlers } from "./queries/agent";
import { openNow, row } from "./queries/openNow";
import { viewHandlers, type ViewServices } from "./queries/views";
import { worktreeCreate, worktreeStart } from "./queries/worktree";
import { createIn, removeCheck, removeIn, startIn } from "./worktrees/inWorkspace";
import type { FileFinder } from "./explorer/findFiles";
import { listFolder, readFile, saveFile } from "./explorer/workspaceFiles";
import type { FileRef } from "@shared/files";
import type { Workspace } from "@shared/workspaces";
import type { WorkspaceWorktreeArgs } from "@shared/worktree";
import { closeSession, type SessionCloser } from "./queries/closeSession";
import type { ShellProcess } from "./terminalLinks";
import { replies } from "./timeline/replies";
import { followed } from "./timeline/follow";
import { problemText } from "@shared/problems";
import type { GitPanel } from "./git/panel";
import type { GitActions } from "./git/actions";
import type { GitHubService } from "./github/service";

/** What a handler can read: the dashboard as of its last refresh, and the time. */
export interface QueryContext {
  dashboard: Dashboard;
  now: number;
  /** The app's terminals: tty -> terminal id, and each one's shell. */
  terminalOnTty?: Map<string, string>;
  shells?: ShellProcess[];
  home?: string;
  /** Session tags (absent where tags aren't kept). */
  tags?: SessionTags;
  /** What the timeline, git changes and answer views read (absent where they aren't available). */
  views?: ViewServices;
  /** What closing a session does (absent: sessions can't be closed here). */
  closer?: SessionCloser;
  /** The agents (absent where they aren't running). */
  agent?: AgentService;
  /** The Git panel's repositories (absent where it isn't available). */
  gitPanel?: GitPanel;
  /** Each coding agent's sign-in (absent where it isn't available). */
  accounts?: () => Promise<AgentAccount[]>;
  /** GitHub for the Git panel's repositories (absent where it isn't available). */
  github?: GitHubService;
  workspaces?: () => Workspace[];
  /** Finds files in the workspaces (absent where they can't be searched). */
  fileFinder?: FileFinder;
  /** What the Git panel does to a repository (absent where it can't). */
  gitActions?: GitActions;
}

/** A listed repository's folder, and what can be done to it. */
function gitTarget(ctx: QueryContext, id: unknown): { root: string; act: GitActions; repo: { root: string; github: string | null } } {
  if (!ctx.gitActions) throw new Error("Git can't be changed here.");
  const repo = gitPanelOf(ctx).repo(String(id));
  if (!repo) throw new Error("That repository isn't in the Git panel any more.");
  return { root: repo.root, act: ctx.gitActions, repo };
}

const fileList = (files: unknown): string[] => (Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : []);

function githubOf(ctx: QueryContext): GitHubService {
  if (!ctx.github) throw new Error("GitHub isn't available here.");
  return ctx.github;
}

function gitPanelOf(ctx: QueryContext): GitPanel {
  if (!ctx.gitPanel) throw new Error("The Git panel isn't available here.");
  return ctx.gitPanel;
}

/** The session tags, or an error the window shows. */
function tagsOf(ctx: QueryContext): SessionTags {
  if (!ctx.tags) throw new Error("Tags aren't available here.");
  return ctx.tags;
}

type Handlers = { [K in QueryKind]: (args: QueryArgs<K>, ctx: QueryContext) => QueryResult<K> | Promise<QueryResult<K>> };

/** A session's replies view (null when the row isn't a listed session). */
function repliesOf(sid: unknown, ctx: QueryContext): Replies | null {
  const s = typeof sid === "string" ? ctx.dashboard.sessions.find((x) => x.sid === sid) : undefined;
  return s ? replies(s, ctx.now, ctx.terminalOnTty?.get(s.tty) ?? null) : null;
}

const SENT_KINDS = new Set(["dash", "enter"]);

const handlers: Handlers = {
  replies: ({ sid }, ctx) => repliesOf(sid, ctx),
  follow: ({ sid }, ctx) => {
    const s = ctx.dashboard.sessions.find((x) => x.sid === sid);
    return s ? followed(s, ctx.now) : null;
  },
  compareReplies: ({ left, right }, ctx) => ({ left: repliesOf(left, ctx), right: repliesOf(right, ctx) }),
  noteSent: ({ sid, kind, text }, ctx) => {
    const s = ctx.dashboard.sessions.find((x) => x.sid === sid);
    if (!s || !SENT_KINDS.has(kind)) return { noted: false };
    ctx.dashboard.addFlow(ctx.now, s.sid, s.name, kind, kind === "enter" ? "" : String(text ?? ""));
    return { noted: true };
  },
  tags: ({ includeClosed }, ctx) => tagsOf(ctx).roster(includeClosed === true, ctx.now),
  tagCreate: ({ name }, ctx) => tagsOf(ctx).create(name),
  tagRename: ({ id, name }, ctx) => tagsOf(ctx).rename(id, name),
  tagDelete: ({ id }, ctx) => tagsOf(ctx).delete(id),
  tagAssign: ({ sid, owner, ids }, ctx) => tagsOf(ctx).assign(sid, owner, ids),
  row: ({ sid }, ctx) => row(String(sid), { ...ctx, sessions: ctx.dashboard.sessions }),
  openNow: (_args, ctx) => openNow({ ...ctx, sessions: ctx.dashboard.sessions }),
  closeSession: async ({ sid }, ctx) => {
    if (!ctx.closer) return { closed: false, error: "Sessions can't be closed here." };
    const result = await closeSession(String(sid), ctx.dashboard.sessions, ctx.closer);
    if (result.closed) ctx.dashboard.rescan();                      // it leaves the list on the next refresh
    return result;
  },
  worktreeStart: ({ sid }, ctx) => worktreeStart(String(sid), ctx.dashboard.sessions, { home: ctx.home ?? "" }),
  worktreeCreate: (args, ctx) => worktreeCreate(args, ctx.dashboard.sessions, { home: ctx.home ?? "" }),
  worktreeStartIn: ({ workspace, folder }, ctx) => startIn(ctx.workspaces?.() ?? [], String(workspace), String(folder), { home: ctx.home ?? "" }),
  worktreeCreateIn: (args, ctx) => createIn(ctx.workspaces?.() ?? [], cleanArgs(args), { home: ctx.home ?? "" }),
  worktreeRemoveCheck: ({ workspace, path }, ctx) => removeCheck(ctx.workspaces?.() ?? [], String(workspace), String(path), { home: ctx.home ?? "" }),
  filesList: (ref, ctx) => listFolder(ctx.workspaces?.() ?? [], cleanRef(ref)),
  filesFind: ({ query, near }, ctx) => ctx.fileFinder?.find(ctx.workspaces?.() ?? [], String(query ?? ""), String(near ?? "")) ?? [],
  fileRead: (ref, ctx) => readFile(ctx.workspaces?.() ?? [], cleanRef(ref)),
  fileSave: (args, ctx) => saveFile(ctx.workspaces?.() ?? [], cleanRef(args), String(args.text ?? ""), args.eol === "\r\n" ? "\r\n" : "\n",
    String(args.version ?? ""), args.force === true),
  worktreeRemove: ({ workspace, path }, ctx) => removeIn(ctx.workspaces?.() ?? [], String(workspace), String(path), { home: ctx.home ?? "" }),
  gitRepos: (_args, ctx) => gitPanelOf(ctx).view(),
  gitFile: ({ repo, path }, ctx) => gitPanelOf(ctx).file(String(repo), String(path)),
  gitBranches: ({ repo }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    return act.branches(root);
  },
  gitStage: async ({ repo, files, staged }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    await (staged === true ? act.stage(root, fileList(files)) : act.unstage(root, fileList(files)));
    return { done: true };
  },
  gitCommit: async ({ repo, message, all, then }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    const hash = await act.commit(root, String(message ?? ""), all === true);
    if (then === "push") await act.push(root);
    else if (then === "sync") await act.sync(root);
    if (then === "push" || then === "sync") ctx.github?.forget(String(repo));
    return { hash };
  },
  gitBranch: async ({ repo, branch, create }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    await (create === true ? act.create(root, String(branch)) : act.switchTo(root, String(branch)));
    return { done: true };
  },
  gitSync: async ({ repo, action }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    if (action === "fetch") await act.fetch(root);
    else if (action === "pull") await act.pull(root);
    else if (action === "push") await act.push(root);
    else if (action === "sync") await act.sync(root);
    else throw new Error("Fetch, pull, push or sync.");
    if (action !== "fetch") ctx.github?.forget(String(repo));
    return { done: true };
  },
  githubCreatePull: async ({ repo, head, title, body, base, draft }, ctx) => {
    const { root, act } = gitTarget(ctx, repo);
    const branches = await act.branches(root);
    const from = String(head || branches.current || "");
    if (!from) throw new Error("Choose the branch the pull request comes from.");
    await act.pushBranch(root, from);                   // GitHub needs the branch and its newest commits
    return githubOf(ctx).create(String(repo), { head: from, base: String(base || branches.base), title: String(title ?? ""),
      body: String(body ?? ""), draft: draft === true });
  },
  agentAccounts: (_args, ctx) => {
    if (!ctx.accounts) throw new Error("Agents' sign-ins aren't available here.");
    return ctx.accounts();
  },
  githubStatus: ({ fresh }, ctx) => githubOf(ctx).status(fresh === true),
  githubPulls: ({ repo, fresh }, ctx) => githubOf(ctx).pulls(String(repo), fresh === true),
  githubPull: ({ repo, number }, ctx) => githubOf(ctx).pull(String(repo), Number(number)),
  githubPullDiff: ({ repo, number }, ctx) => githubOf(ctx).diff(String(repo), Number(number)),
  githubMerge: ({ repo, number, method }, ctx) => githubOf(ctx).merge(String(repo), Number(number), method),
  ...viewHandlers,
  ...agentHandlers,
};

/** Answers one query; a handler that throws becomes an error the window can show. */
export async function answer<K extends QueryKind>(kind: K, args: QueryArgs<K>, ctx: QueryContext): Promise<QueryReply<K>> {
  const handler = (handlers as Record<string, ((a: unknown, c: QueryContext) => unknown) | undefined>)[kind];
  if (!handler) return { ok: false, error: `Unknown query ${String(kind)}.` };
  try {
    return { ok: true, result: (await handler(args, ctx)) as QueryResult<K> };
  } catch (error) {
    return { ok: false, error: problemText(error) };
  }
}

const cleanArgs = (a: WorkspaceWorktreeArgs): WorkspaceWorktreeArgs => {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return { workspace: text(a.workspace), folder: text(a.folder), source: text(a.source), base: text(a.base), branch: text(a.branch),
    destination: text(a.destination), kind: text(a.kind), copyEnv: a.copyEnv === true };
};

const cleanRef = (r: FileRef): FileRef => ({ workspace: String(r.workspace ?? ""), root: String(r.root ?? ""), path: String(r.path ?? "") });
