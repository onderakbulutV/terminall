// What General Agent Chat and the agents tell the user: a message in the window for a few seconds and, for what
// can happen while you are elsewhere, a macOS notification. The texts are the Python window's.
import type { AgentNotice } from "@shared/agent";
import { signInNeeded, type SignInNeeded } from "@shared/agentAccounts";
import type { DraftResult } from "./chat";
import { cardSignIn } from "./chatView";
import { DELIVERED, type Card } from "./drafts";
import { APPROVAL, DONE, FAILED, type Mission } from "./missions";

/** A macOS notification: its title and message (posted only when notifications are on). */
export type Notify = (title: string, message: string) => void;

export class AgentNotices {
  private queue: AgentNotice[] = [];

  constructor(private readonly notify: Notify = () => {}) {}

  say(message: string, severity: AgentNotice["severity"] = "information", timeout = 4, title = "Agent",
    signIn: SignInNeeded | null = null): void {
    this.queue.push({ title, message, severity, timeout, ...(signIn ? { signIn } : {}) });
  }

  take(): AgentNotice[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** How a request's drafting ended. */
  drafted(result: DraftResult): void {
    if ("error" in result) {
      this.say(result.error, "warning", 8, "Agent", result.signIn ? signInNeeded(result.signIn) : null);
      return;
    }
    const n = result.cards;
    const asks = result.questions.length ? ` ${result.questions.length} question(s) need you.` : "";
    this.say(`${n} task card${n !== 1 ? "s" : ""} drafted — review them before sending.${asks}`, "information", 5);
  }

  /** What a background run did that the user must hear about. */
  run(kind: "approval" | "finished", card: Card): void {
    let title: string, message: string, severity: AgentNotice["severity"];
    if (kind === "approval") {
      const ask = card.runApprovals.length ? card.runApprovals[card.runApprovals.length - 1].title : "do something";
      [title, message, severity] = ["terminALL · Waiting for your answer", `[${card.project}] asks to ${ask}`, "warning"];
    } else if (card.state === DELIVERED) {
      [title, message, severity] = ["terminALL · Finished", `[${card.project}] ${card.note}`, "information"];
    } else {
      [title, message, severity] = ["terminALL · Background run stopped", `[${card.project}] ${card.note}`, "warning"];
    }
    this.say(message, severity, 8, "Agent", kind === "finished" ? cardSignIn(card) : null);
    this.notify(title, message);
  }

  /** A step of a chain has the earlier step's answer and waits for your approval. */
  stepReady(card: Card): void {
    const message = `Step ${card.step} for ${card.project} has the answer of step ${card.step - 1}: review and approve it.`;
    this.say(message, "information", 10);
    this.notify("terminALL · Next step ready", message);
  }

  /** Where a card typed into a session got to (a background run tells its own end). */
  sent(card: Card, state: string): void {
    this.say(`[${card.project}] ${state}: ${card.note}`, state === DELIVERED ? "information" : "warning", 6);
    // a chain may be running while the user is elsewhere: a stopped step must reach them
    if (state !== DELIVERED && card.chain) this.notify(`terminALL · Step ${card.step} ${state}`, `[${card.project}] ${card.note}`);
  }

  /** A request of an agent's step that auto mode left for you. */
  held(m: Mission, what: string, why: string): void {
    const message = `[${m.name}] asks to ${what} — ${why}. Allow or deny it.`;
    this.say(message, "warning", 10);
    this.notify("terminALL · Agent needs you", message);
  }

  /** An agent that now needs you, or that ended. */
  agent(state: string, m: Mission): void {
    const severity = state === DONE || state === APPROVAL ? "information" : "warning";
    const titles: Record<string, string> = { [DONE]: "Agent finished", [FAILED]: "Agent failed", [APPROVAL]: "Agent step ready" };
    const message = `[${m.name}] ${m.note}`;
    this.say(message, severity, 8, "Agent", m.signIn ? signInNeeded(m.signIn) : null);
    this.notify("terminALL · " + (titles[state] ?? "Agent needs you"), message);
  }
}
