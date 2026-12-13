// Session tags joined to the dashboard's sessions: who each session's tags belong to, the chips each row shows,
// Settings › Tags' list, and its changes. Runs on the dashboard's thread, which knows the sessions.
import type { TagAssignment, TagChange, TagChip, TagInfo, TagRoster, TagRosterRow } from "@shared/tags";
import type { Session } from "../claude/session";
import type { Owner } from "../codex/owners";
import type { Dashboard } from "../dashboard";
import type { Tags } from "./tags";
import { tagTone } from "./tone";

/** How often the tags of Codex windows that exited are dropped, in seconds. */
const CLEANUP_EVERY = 60;

/** Who a session's tags belong to: a Claude Code session by its id; a Codex row as its scan said. */
export function tagOwner(s: Session, codexOwners: Map<string, Owner>): Owner | null {
  if (s.agent === "claude") return { owner: `claude:${s.sid}`, durable: true };
  return codexOwners.get(s.sid) ?? null;
}

/** The pid of a Codex window's own owner ("codex-run:<pid>[:<start>]"), or null for any other owner. */
export function windowPid(owner: string): number | null {
  const m = /^codex-run:(\d+)(?::\d+)?$/.exec(owner);
  return m ? Number(m[1]) : null;
}

/** Whether a process is still running (a process of another user counts as running). */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export class SessionTags {
  private lastCleanup = -Infinity;
  private lastProblem = "";

  constructor(
    private readonly tags: Tags,
    private readonly dashboard: Dashboard,
    private readonly projectOf: (cwd: string) => string,
    private readonly running: (pid: number) => boolean = isRunning,
  ) {}

  /** The chips of each session, worked out once for a whole table. */
  chipsOf(): (s: Session) => TagChip[] {
    const chips = this.tags.chips();
    return (s) => {
      const owner = this.ownerOf(s);
      return (owner ? chips[owner.owner] ?? [] : []).map(([id, name]) => ({ id, name, tone: tagTone(id) }));
    };
  }

  /** Settings › Tags: every tag, and every session that can have tags, in the dashboard's order. */
  roster(includeClosed: boolean, now: number): TagRoster {
    const rows: TagRosterRow[] = [];
    for (const s of this.dashboard.ordered(includeClosed, now)) {
      const owner = this.ownerOf(s);
      if (!owner) continue;
      rows.push({
        sid: s.sid, owner: owner.owner, durable: owner.durable, name: s.name, agent: s.agent, project: this.projectOf(s.cwd),
        where: s.live && s.tty !== "" && s.tty !== "-" ? s.tty : "", live: s.live, on: this.tags.of(owner.owner),
      });
    }
    return { tags: this.catalog(), rows, problems: [...this.tags.problems] };
  }

  create(name: unknown): TagChange {
    const { error } = this.tags.create(name);
    return { tags: this.catalog(), error, removed: 0 };
  }

  rename(id: unknown, name: unknown): TagChange {
    return { tags: this.catalog(), error: this.tags.rename(id, name), removed: 0 };
  }

  delete(id: unknown): TagChange {
    const { removed, error } = this.tags.delete(id);
    return { tags: this.catalog(), error, removed };
  }

  /** Saves a session's whole list of tags. `owner` is the one Settings was given: it must still be the
   *  session's, unless it is a session or thread id, which stays the same session wherever its row is. A
   *  window that was replaced meanwhile never gets another one's tags. */
  assign(sid: unknown, owner: unknown, ids: unknown): TagAssignment {
    const durable = this.durableFor(String(sid), String(owner));
    if (durable === null) {
      return { on: [], error: "That row changed while its tags were open (its window closed or was replaced) — nothing "
        + "was saved. Open its tags again." };
    }
    const error = this.tags.assign(owner, ids, durable);
    return { on: error ? [] : this.tags.of(String(owner)), error };
  }

  /** After each refresh: a Codex window whose thread became known hands its tags to the thread, and now and then
   *  the tags of Codex windows that exited are dropped. Returns what went wrong, once ("" when nothing did, or
   *  when it was already told). */
  tick(now: number): string {
    const problems = [...this.dashboard.codexAdoptions].map(([window, thread]) => this.tags.adopt(window, thread));
    if (now - this.lastCleanup >= CLEANUP_EVERY) {
      this.lastCleanup = now;
      const gone = this.tags.owners().filter((o) => {
        const pid = windowPid(o);
        return pid !== null && !this.running(pid);
      });
      if (gone.length) problems.push(this.tags.forget(gone));
    }
    const problem = problems.find(Boolean) ?? "";
    const fresh = problem !== this.lastProblem ? problem : "";
    this.lastProblem = problem;
    return fresh;
  }

  private catalog(): TagInfo[] {
    return this.tags.catalog().map((t) => ({ ...t, tone: tagTone(t.id) }));
  }

  private ownerOf(s: Session): Owner | null {
    return tagOwner(s, this.dashboard.codexOwners);
  }

  private durableFor(sid: string, owner: string): boolean | null {
    const session = this.dashboard.sessions.find((s) => s.sid === sid);
    const now = session ? this.ownerOf(session) : null;
    if (now && now.owner === owner) return now.durable;
    const lasting = windowPid(owner) === null && this.dashboard.sessions.some((s) => {
      const o = this.ownerOf(s);
      return o?.owner === owner && o.durable;
    });
    return lasting ? true : null;
  }
}
