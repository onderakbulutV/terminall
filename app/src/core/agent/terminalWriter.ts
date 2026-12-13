// Types a task card into one of the app's own terminals (the Dispatcher's SessionWriter). What terminALL's Python
// app did through Terminal.app (dispatch.py, messaging.py), done by writing to the terminal's PTY and reading its
// screen: find the input line, never type into a menu, clear a leftover draft so the card goes alone, wait for the
// text to show, press Enter, and press it again when the agent took it as part of a long paste.
//
// A PTY write adds no Enter (Terminal.app's `do script` did): the card goes in as a bracketed paste, which no agent
// submits by itself, so the Enter is always this writer's own, after the text was seen on the input line. A session
// outside the app's terminals can't be written to; problem() says so.
import { parseQuestion } from "../questions/parse";
import type { Outcome, SessionWriter } from "./dispatch";
import type { Target } from "./drafts";
import { CLEAR_INPUT, CLEAR_LINES, CLEAR_PASSES, inputBoxLines, inputBoxText, inputLineHas, inputLineStartsWith,
  readInputLine } from "./inputLine";

export const PASTE_START = "\x1b[200~", PASTE_END = "\x1b[201~", ENTER = "\r";
export const SETTLE_READS = [0.5, 0.7, 1.0];      // pauses before each screen read after typing
export const LATE_READS = Array<number>(7).fill(1); // more reads, for a long paste the agent draws late
export const ENTER_RECHECKS = [1.5, 2.5];         // after the Enter: if the text still waits in the box, press it again
export const CLEAR_READS = [0.3, 0.5, 0.8];       // after clearing: pauses before each read that checks the box

/** The app's terminals as the writer reaches them (the worker asks the main process). */
export interface TerminalIo {
  /** The app's terminal on this tty, or null when the session runs elsewhere. */
  terminalOn(tty: string): string | null;
  /** What the terminal shows now (a fresh read); null when it has closed. */
  screen(terminal: string): Promise<string | null>;
  /** Writes to the terminal's PTY; false when it has closed. */
  write(terminal: string, data: string): Promise<boolean>;
  /** Is `agent` (claude, codex) the foreground program of the tty? (If not, text would reach the shell.) */
  agentInFront(tty: string, agent: string): boolean;
  sleep(seconds: number): Promise<void>;
  /** A menu or question is open on the screen (one keystroke there could pick an option). */
  menuOpen?(agent: string, screen: string): boolean;
}

interface Cleared {
  ok: boolean;
  why: string;
  cleared: boolean;
  kept: boolean;          // the box showed text the clear didn't change (a suggestion): typing replaces it
}

type Typed = Outcome & { cleared: boolean; written: boolean };

export class TerminalWriter implements SessionWriter {
  /** tty -> the text typed there last, and whether its Enter needs the line to begin with it. */
  private readonly typed = new Map<string, { text: string; strict: boolean }>();

  constructor(private readonly io: TerminalIo) {}

  private menu(agent: string, screen: string): boolean {
    return this.io.menuOpen ? this.io.menuOpen(agent, screen) : parseQuestion(screen) !== null;
  }

  private async read(terminal: string): Promise<string> {
    return (await this.io.screen(terminal)) ?? "";
  }

  async problem(t: Target): Promise<string> {
    const terminal = this.io.terminalOn(t.tty);
    if (!terminal) {
      return `${t.name} doesn't run in one of terminALL's terminals, so terminALL can't type into it — open the session `
        + "in terminALL, or send the prompt from its own window.";
    }
    if (!this.io.agentInFront(t.tty, t.agent)) return `${t.agent} is not in the foreground of ${t.tty}.`;
    const screen = await this.read(terminal);
    if (this.menu(t.agent, screen)) return `A menu is open in ${t.name} — answer it first.`;
    const { state } = readInputLine(screen);
    if (state === "none") return `In ${t.name}, terminALL can't find its input line.`;
    if (state === "menu") return `In ${t.name}, a menu is open.`;
    return "";
  }

  async type(t: Target, text: string): Promise<Typed> {
    const fail = (why: string, cleared = false, written = false): Typed => ({ ok: false, why, cleared, written });
    const terminal = this.io.terminalOn(t.tty);
    if (!terminal) return fail("it doesn't run in one of terminALL's terminals");
    const r = await this.clearDraft(terminal, t.tty, t.agent, await this.read(terminal));
    if (!r.ok) return fail(`its input box already had text, which couldn't be cleared (${r.why})`);
    if (!this.io.agentInFront(t.tty, t.agent)) return fail(`${t.agent} left the foreground`, r.cleared);
    if (!(await this.io.write(terminal, PASTE_START + text + PASTE_END))) return fail("its terminal has closed", r.cleared);
    this.typed.set(t.tty, { text, strict: r.kept });
    // wait for the text to settle on the input line: the same on two reads in a row (a long paste is drawn late)
    let shown: string | null = null;
    for (const pause of [...SETTLE_READS, ...LATE_READS]) {
      await this.io.sleep(pause);
      const screen = await this.read(terminal);
      if (this.menu(t.agent, screen)) return fail("a menu opened right after typing", r.cleared, true);
      if (!inputLineHas(screen, text).ok) {
        shown = null;
        continue;
      }
      const line = readInputLine(screen).text;
      if (line === shown) return { ok: true, why: "", cleared: r.cleared, written: true };
      shown = line;
    }
    if (shown === null) return fail("the text didn't show on its input line", r.cleared, true);
    return { ok: true, why: "", cleared: r.cleared, written: true };
  }

  /** Empties the input box when it shows text, before the card is typed: a draft, a paste or text an earlier send
   *  typed would otherwise go out with it. Nothing is submitted; the box is read again until it shows empty. */
  private async clearDraft(terminal: string, tty: string, agent: string, screen: string): Promise<Cleared> {
    const before = readInputLine(screen);
    if (before.state !== "text") return { ok: true, why: "", cleared: false, kept: false };
    const no = (why: string): Cleared => ({ ok: false, why, cleared: false, kept: false });
    const most = CLEAR_LINES * CLEAR_PASSES;
    if (inputBoxLines(screen) > most) return no(`it shows more than ${most} lines, more than terminALL clears safely; clear it there`);
    let box = inputBoxText(screen);
    for (let burst = 0; burst < CLEAR_PASSES; burst++) {
      if (!this.io.agentInFront(tty, agent)) return no(burst ? `${agent} left the foreground` : `${agent} is not in the foreground`);
      if (!(await this.io.write(terminal, CLEAR_INPUT))) return no("its terminal has closed");
      const last = box;
      let shrank = false, shown = before.text;
      for (const pause of CLEAR_READS) {
        await this.io.sleep(pause);
        const now = await this.read(terminal);
        if (this.menu(agent, now)) return no("a menu opened");
        const line = readInputLine(now);
        if (line.state === "empty") return { ok: true, why: "", cleared: true, kept: false };
        if (line.state !== "text") return no(line.state === "menu" ? "a menu opened" : "its input line can't be found");
        shown = line.text;
        box = inputBoxText(now);
        if (box !== last) {
          shrank = true;                   // some of it went: another burst takes the rest
          break;
        }
      }
      if (shrank) continue;
      if (burst === 0 && shown === before.text) return { ok: true, why: "", cleared: false, kept: true };   // a suggestion
      return no("some of it is still there");   // it stopped getting shorter
    }
    return no("some of it is still there");
  }

  async submit(t: Target): Promise<Outcome> {
    const terminal = this.io.terminalOn(t.tty);
    const typed = this.typed.get(t.tty);
    if (!terminal || !typed) return { ok: false, why: "its terminal has closed" };
    const why = await this.enterProblem(terminal, t, typed.text, typed.strict);
    if (why) return { ok: false, why };
    if (!(await this.io.write(terminal, ENTER))) return { ok: false, why: "its terminal has closed" };
    this.typed.delete(t.tty);
    // an agent can take an Enter that comes while it still reads a long paste as part of the paste: the text then
    // waits in the box. Press it again, with the same checks, a few times.
    for (const pause of ENTER_RECHECKS) {
      await this.io.sleep(pause);
      const screen = await this.read(terminal);
      if (this.menu(t.agent, screen) || !inputLineHas(screen, typed.text).ok) break;   // submitted (or something else)
      if (!this.io.agentInFront(t.tty, t.agent)) break;
      await this.io.write(terminal, ENTER);
    }
    return { ok: true, why: "" };
  }

  /** Why the Enter can't go now ("" when it can): the text must still be the one on the input line. */
  private async enterProblem(terminal: string, t: Target, text: string, strict: boolean): Promise<string> {
    if (!this.io.agentInFront(t.tty, t.agent)) return `${t.agent} left the foreground`;
    const screen = await this.read(terminal);
    if (this.menu(t.agent, screen)) return "a menu opened";
    if (!inputLineHas(screen, text).ok) return "the input line changed";
    if (strict && !inputLineStartsWith(screen, text)) return "the input line holds other text as well";
    return "";
  }
}
