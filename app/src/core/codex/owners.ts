// Who a Codex row's tags belong to. A Codex thread keeps its id when it closes and opens again; a Codex window
// whose thread isn't known for sure is one process, named by its pid and the second it started.
import { VERIFIED, type MatchRule } from "./threads";

export interface Owner {
  owner: string;             // "codex:<thread id>", or "codex-run:<pid>[:<start>]" for the window itself
  durable: boolean;          // false: it can't be told apart after a restart, so its tags stay in memory
}

/** The owner of one process: "codex-run:4100:20261209173054", or "codex-run:4100" without its start time. */
export function windowOwner(pid: number, start: string): Owner {
  return start ? { owner: `codex-run:${pid}:${start}`, durable: true } : { owner: `codex-run:${pid}`, durable: false };
}

export class CodexOwners {
  private readonly verified = new Map<string, string>();  // "pid:start" -> the thread it is known to run

  /** A window's owner: its thread once that is known for sure (its command line or its footer said so), else
   *  the window itself. A thread known for sure stays the owner while a prompt hides the footer (no thread is
   *  matched then); a match to another thread (/new in the same window) ends it, and only a sure link makes
   *  that thread the owner. `adoptions` gets window owner -> thread owner for each window its thread owns. */
  owner(pid: number, start: string, thread: string, how: MatchRule | undefined, adoptions: Map<string, string>): Owner {
    const window = windowOwner(pid, start);
    const key = `${pid}:${start}`;
    if (thread && how && VERIFIED.has(how)) this.verified.set(key, thread);
    else if (thread && this.verified.has(key) && this.verified.get(key) !== thread) this.verified.delete(key);
    const known = this.verified.get(key);
    if (!known) return window;
    adoptions.set(window.owner, `codex:${known}`);
    return { owner: `codex:${known}`, durable: true };
  }
}
