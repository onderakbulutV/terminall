// The handlers of the timeline, git changes and answer views' queries, and what they read in the dashboard thread.
import type { QueryArgs, QueryResult } from "@shared/queries";
import type { GitRoots } from "../git/root";
import type { QueryContext } from "../queries";
import type { SessionQuestions } from "../questions/watch";
import type { RecentWork } from "../recent/recentWork";
import type { ChangeLists } from "./changes";
import { answerOutcome, askedQuestion, prepareAnswer, type PendingAnswers, type QuestionContext } from "./questions";
import { timelineFor } from "./timeline";

/** What these views read besides the dashboard (kept by the dashboard thread). */
export interface ViewServices {
  git: GitRoots;
  historyHours: number;
  questions: SessionQuestions;
  recent: RecentWork;
  /** What each of the app's terminals shows, by terminal id. */
  screens(): Record<string, string>;
  changes: ChangeLists;
  pending: PendingAnswers;
}

type ViewKind = "timeline" | "changes" | "change" | "question" | "answerInput" | "answerResult";
type ViewHandlers = { [K in ViewKind]: (args: QueryArgs<K>, ctx: QueryContext) => QueryResult<K> };

function servicesOf(ctx: QueryContext): ViewServices {
  if (!ctx.views) throw new Error("This view isn't available here.");
  return ctx.views;
}

function questionContext(ctx: QueryContext): QuestionContext {
  const views = servicesOf(ctx);
  const terminals = ctx.terminalOnTty ?? new Map<string, string>();
  return {
    sessions: ctx.dashboard.sessions,
    questions: views.questions,
    screenOf: (tty) => {
      const id = terminals.get(tty);
      return id === undefined ? undefined : views.screens()[id];
    },
    terminalOf: (tty) => terminals.get(tty),
    pending: views.pending,
  };
}

export const viewHandlers: ViewHandlers = {
  timeline: (args, ctx) => {
    const { git, historyHours } = servicesOf(ctx);
    return timelineFor(args, { sessions: ctx.dashboard.sessions, flow: ctx.dashboard.feed.events, git, historyHours, now: ctx.now });
  },
  changes: (args, ctx) => {
    const { changes, git, recent } = servicesOf(ctx);
    const sessions = ctx.dashboard.sessions;
    return changes.list(args, { sessions, git, now: ctx.now, edits: (limit) => recent.edits(sessions, limit) });
  },
  change: ({ id }, ctx) => {
    const { changes, git } = servicesOf(ctx);
    return changes.show(String(id), git.home);
  },
  question: ({ sid }, ctx) => askedQuestion(String(sid), questionContext(ctx)),
  answerInput: (args, ctx) => prepareAnswer(args, questionContext(ctx)),
  answerResult: (args, ctx) => answerOutcome(args, questionContext(ctx)),
};
