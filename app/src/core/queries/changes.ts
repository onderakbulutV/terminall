// The git changes view's queries: "changes" lists the changed files of the selected row (or of every open
// session) and remembers them by id; "change" shows one of the last list's files, so the window never names a path.
import type { ChangesArgs, ChangesView, ChangeView } from "@shared/changes";
import type { Pair } from "@shared/queries";
import type { Session } from "../claude/session";
import { collectChanges, type ChangedFile } from "../git/changes";
import { changesView, changeView } from "../git/changesView";
import type { GitRoots } from "../git/root";
import { scopeForAll, scopeForSession, type ChangeScope } from "../git/scope";
import type { RecentEdit } from "../git/sessionRepos";

/** Edits a scope looks through (the Python app's recent_edits(400)). */
const SCOPE_EDITS = 400;

export interface ChangesContext {
  sessions: Session[];
  git: GitRoots;
  /** Files edited recently, newest first, at most `limit`. */
  edits(limit: number): RecentEdit[];
  now: number;
}

function scopeFor({ sid, all }: ChangesArgs, ctx: ChangesContext): ChangeScope {
  const edits = ctx.edits(SCOPE_EDITS);
  if (all) return scopeForAll(ctx.sessions, edits, ctx.git, ctx.now);
  const s = ctx.sessions.find((x) => x.sid === sid);
  return s ? scopeForSession(s, edits, ctx.git, ctx.now) : { label: "?", roots: new Set(), edits: [] };
}

/** The last list's files by id, and the diffs already shown. */
export class ChangeLists {
  private run = 0;
  private files = new Map<string, ChangedFile>();
  private shown = new Map<string, ChangeView>();

  /** A new list; the ids of the one before stop working. */
  list(args: ChangesArgs, ctx: ChangesContext): ChangesView {
    return this.lists([{ sid: typeof args.sid === "string" ? args.sid : null, all: args.all === true }], ctx)[0];
  }

  /** Two rows' lists side by side (the compare view): the files of both can be shown. */
  pair(left: string | null, right: string | null, ctx: ChangesContext): Pair<ChangesView> {
    const [l, r] = this.lists([{ sid: left, all: false }, { sid: right, all: false }], ctx);
    return { left: l, right: r };
  }

  /** New lists, one per scope, whose files all keep their ids until the next call. */
  private lists(scopes: ChangesArgs[], ctx: ChangesContext): ChangesView[] {
    this.run += 1;
    this.files = new Map();
    this.shown = new Map();
    return scopes.map((args, side) => {
      const scope = scopeFor(args, ctx);
      const files = collectChanges(scope.roots, scope.edits, ctx.git);
      const ids = new Map(files.map((f, i) => [f, scopes.length > 1 ? `${this.run}:${side}:${i}` : `${this.run}:${i}`]));
      for (const [f, id] of ids) this.files.set(id, f);
      return changesView(scope.label, files, ids, args.all, ctx.git.home);
    });
  }

  /** One file of the last list. */
  show(id: string, home: string): ChangeView {
    const known = this.shown.get(id);
    if (known) return known;
    const f = this.files.get(String(id));
    if (!f) throw new Error("That file is no longer in the list — press t or reopen the view");
    const view = changeView(f, home);
    this.shown.set(id, view);
    return view;
  }
}
