// Test helpers for the agents' engine: two simulated sessions (Claude Code in "terminall", Codex in
// "mobile-app") with their records, and a terminal writer that records every keystroke. Synthetic data only;
// nothing reaches a real terminal.
import type { Activity, Status } from "../claude/session";
import type { Turn } from "../claude/transcript";
import type { DispatchStore, Outcome, SessionWriter } from "./dispatch";
import { newCard, type Card, type CardIds, type Target } from "./drafts";
import { FakeProvider } from "./fakeProvider";
import { validate, type Provider } from "./plan";
import { projects, route, type ProjectSource, type SessionLike } from "./routing";

export const CODE = "/Users/test/code";
export const CLAUDE_SID = "11111111-1111-4111-8111-111111111111";
export const CODEX_SID = "codex:5100";
export const REQUEST = "Add a command palette to Terminall and improve draft search in Mobile-app.";

export class FakeSession implements SessionLike {
  live = true;
  main: { turns: Turn[]; lastInterrupt: number } | null = { turns: [], lastInterrupt: 0 };
  status: Status = "idle";
  lastTs = 0;
  doing = "";

  constructor(
    public sid: string,
    public name: string,
    public agent: string,
    public pid: number | null,
    public tty: string,
    public cwd: string,
  ) {}

  activity(): Activity {
    return { status: this.live ? this.status : "closed", doing: this.doing };
  }
}

/** The sessions, their folders and their records, as routing and the dispatcher read them. */
export class FakeWorld implements DispatchStore, ProjectSource {
  now = 1_765_000_000;
  sessions: FakeSession[];
  folders: string[] = [];
  repos = [`${CODE}/terminall`, `${CODE}/mobile-app`];
  gone = new Set<string>();               // folders that no longer exist
  outside = new Set<string>();            // ttys of another app's terminals
  flows: [string, string][] = [];
  claude: FakeSession;
  codex: FakeSession;

  constructor() {
    this.claude = new FakeSession(CLAUDE_SID, "terminall-7", "claude", 4242, "ttys001", `${CODE}/terminall`);
    this.claude.main!.turns.push({ ts: this.now - 600, role: "user", text: "Earlier work" });
    this.codex = new FakeSession(CODEX_SID, "mobile-app", "codex", 5100, "ttys002", `${CODE}/mobile-app`);
    this.sessions = [this.claude, this.codex];
  }

  clock = (): number => this.now;

  find(sid: string): FakeSession | undefined {
    return this.sessions.find((s) => s.sid === sid);
  }

  folderExists(path: string): boolean {
    return !this.gone.has(path);
  }

  gitRoot(path: string): string | null {
    return this.repos.find((r) => path === r || path.startsWith(r + "/")) ?? null;
  }

  runsHere(tty: string): boolean {
    return !this.outside.has(tty);
  }

  async refresh(): Promise<void> {}

  addFlow(_ts: number, sid: string, _name: string, kind: string): void {
    this.flows.push([sid, kind]);
  }

  /** The session in this terminal records a prompt, a second after the last thing it recorded. */
  record(tty: string, text: string): void {
    const s = this.sessions.find((x) => x.tty === tty);
    if (!s?.main) return;
    this.now += 1;
    s.main.turns.push({ ts: this.now, role: "user", text });
  }
}

/** Types into the simulated sessions: what is on each input line, and every call, in order. */
export class FakeWriter implements SessionWriter {
  calls: [string, string, string][] = [];           // ["type" | "enter", tty, text]
  input = new Map<string, string>();
  problems = new Map<string, string>();              // tty -> why it can't take text
  failType = "";                                     // why typing fails ("" when it works)
  typedButUnseen = false;                            // the text reaches the terminal but never shows on the input line
  onType: ((tty: string, text: string) => void) | null = null;
  onSubmit: (tty: string, text: string) => void;

  constructor(world: FakeWorld) {
    this.onSubmit = (tty, text) => world.record(tty, text);
  }

  async problem(t: Target): Promise<string> {
    return this.problems.get(t.tty) ?? "";
  }

  async type(t: Target, text: string): Promise<Outcome & { cleared: boolean; written: boolean }> {
    this.onType?.(t.tty, text);
    if (this.failType) return { ok: false, why: this.failType, cleared: false, written: false };
    const cleared = Boolean(this.input.get(t.tty));
    this.calls.push(["type", t.tty, text]);
    if (this.typedButUnseen) return { ok: false, why: "the text didn't show", cleared, written: true };
    this.input.set(t.tty, text);
    return { ok: true, why: "", cleared, written: true };
  }

  async submit(t: Target): Promise<Outcome> {
    this.calls.push(["enter", t.tty, ""]);
    const text = this.input.get(t.tty) ?? "";
    this.input.set(t.tty, "");
    this.onSubmit(t.tty, text);
    return { ok: true, why: "" };
  }
}

/** Drafts a request as the chat does: one card per task, routed to its project and session (a later step of a
 *  chain waits for the earlier one). */
export async function draft(world: FakeWorld, ids: CardIds, request = REQUEST, provider: Provider = new FakeProvider(),
  rules = ""): Promise<Card[]> {
  const known = projects(world);
  const names = [...new Set(known.map((p) => p.name))].sort();
  const plan = validate(await provider.plan(request, names), names);
  const cards: Card[] = [];
  for (const t of plan.tasks) {
    const card = newCard(ids.next(), t.project, t.goal, t);
    card.rules = rules;
    card.agent = t.agent === "any" ? "" : t.agent;
    if (t.after >= 0 && t.after < cards.length) {
      const prev = cards[t.after];
      prev.chain = prev.chain || "chain-" + prev.id;
      prev.step = prev.step || 1;
      card.chain = prev.chain;
      card.step = prev.step + 1;
      card.after = prev.id;
    }
    route(card, known, world.now);
    cards.push(card);
  }
  return cards;
}

export const byProject = (cards: Card[]): Record<string, Card> => Object.fromEntries(cards.map((c) => [c.project, c]));
