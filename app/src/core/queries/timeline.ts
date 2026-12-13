// The "timeline" query: one row's timeline or every session's, searched. The app has no plain terminal rows and
// no recorded shell commands yet, so its timeline holds the sessions and the live feed's status changes.
import type { Timeline, TimelineArgs } from "@shared/timeline";
import type { Session } from "../claude/session";
import type { GitRoots } from "../git/root";
import type { FlowEvent, TimelineSource } from "../timeline/source";
import { buildTimeline } from "../timeline/timeline";

const MAX_QUERY = 200;

export interface TimelineContext {
  sessions: Session[];
  flow: FlowEvent[];
  git: GitRoots;
  historyHours: number;
  now: number;
}

/** What the timeline reads, from the dashboard as of its last refresh. */
export function timelineSource(ctx: TimelineContext): TimelineSource {
  return {
    now: ctx.now, recentHours: ctx.historyHours, home: ctx.git.home, sessions: ctx.sessions,
    projectOf: (cwd) => ctx.git.projectOf(cwd), terminals: [], flow: ctx.flow,
    shellCommands: [], shellLive: new Map(), shellProjects: new Map(), shellHistoryEnabled: false,
  };
}

/** The selected row's timeline, or every session's with `all` (or with no row selected). */
export function timelineFor({ sid, all, query }: TimelineArgs, ctx: TimelineContext): Timeline {
  const key = all === true ? null : (typeof sid === "string" && sid) || null;
  return buildTimeline(timelineSource(ctx), key, String(query ?? "").slice(0, MAX_QUERY));
}
