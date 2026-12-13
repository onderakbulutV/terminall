import { describe, expect, it } from "vitest";
import { backgroundTarget, type Target } from "./drafts";
import { CLEAR_INPUT, inputBoxLines, inputLineHas, inputLineStartsWith, readInputLine } from "./inputLine";
import { ENTER, PASTE_END, PASTE_START, TerminalWriter, type TerminalIo } from "./terminalWriter";

const claudeScreen = (input: string) => `⏺ Done.\n\n─────\n❯ ${input}\n─────\n  ⏵⏵ auto mode on`;
const codexScreen = (input: string) => `• Done.\n\n› ${input || "Ask Codex to do anything"}\n\n  GPT high · /x · t\n`;
const MENU = "Allow this command?\n❯ 1. Yes\n  2. No";

/** One simulated agent in one of the app's terminals: its input line, what it submitted, every write. */
class Term implements TerminalIo {
  input = "";
  submitted: string[] = [];
  writes: string[] = [];
  front = true;
  menu = false;
  codex = false;
  late = 0;                    // reads before a paste is drawn
  clearsPerBurst = Infinity;   // characters one clear burst removes (a long box takes several)
  stubborn = false;            // the box shows a suggestion no clear removes
  swallowEnters = 0;           // Enters taken as part of a paste
  onClear: (() => void) | null = null;
  private pending = "";

  terminalOn(tty: string): string | null {
    return tty === "ttys001" ? "t1" : null;
  }

  async screen(): Promise<string> {
    if (this.menu) return MENU;
    if (this.pending && this.late-- <= 0) {
      this.input += this.pending;
      this.pending = "";
    }
    return this.codex ? codexScreen(this.input) : claudeScreen(this.input);
  }

  async write(_terminal: string, data: string): Promise<boolean> {
    this.writes.push(data);
    if (data === CLEAR_INPUT) {
      if (!this.stubborn) this.input = this.input.slice(0, Math.max(0, this.input.length - this.clearsPerBurst));
      this.onClear?.();
    } else if (data === ENTER) {
      if (this.swallowEnters-- > 0) return true;
      this.submitted.push(this.input);
      this.input = "";
    } else if (data.startsWith(PASTE_START)) {
      this.pending += data.slice(PASTE_START.length, -PASTE_END.length);
      if (this.late <= 0) await this.screen();
    }
    return true;
  }

  agentInFront(): boolean {
    return this.front;
  }

  async sleep(): Promise<void> {}

  menuOpen(_agent: string, screen: string): boolean {
    return screen === MENU;
  }
}

const target: Target = { sid: "s1", name: "terminall-7", agent: "claude", pid: 1, tty: "ttys001", root: "/code/terminall", linked: true };
const TEXT = "[terminall] Goal: Add a command palette";

async function sendWith(term: Term, text = TEXT) {
  const writer = new TerminalWriter(term);
  const typed = await writer.type(target, text);
  const entered = typed.ok ? await writer.submit(target) : null;
  return { typed, entered };
}

describe("reading the input line", () => {
  it("finds what is typed, an empty box, a menu, or no input line", () => {
    expect(readInputLine(claudeScreen("half a draft"))).toEqual({ state: "text", text: "half a draft" });
    expect(readInputLine(claudeScreen(""))).toEqual({ state: "empty", text: "" });
    expect(readInputLine(claudeScreen('Try "fix the tests"'))).toEqual({ state: "empty", text: "" });
    expect(readInputLine(codexScreen(""))).toEqual({ state: "empty", text: "" });
    expect(readInputLine(MENU).state).toBe("menu");
    expect(readInputLine("$ ls\nREADME.md").state).toBe("none");
    expect(inputBoxLines(claudeScreen("a"))).toBe(1);
  });

  it("knows the text is waiting, as text or a paste pill, and whether other text is in front of it", () => {
    expect(inputLineHas(claudeScreen(TEXT), TEXT)).toEqual({ ok: true, why: "" });
    expect(inputLineHas(claudeScreen("[Pasted text #1 +3 lines]"), TEXT).ok).toBe(true);
    expect(inputLineHas(claudeScreen(""), TEXT).why).toMatch(/^input line is empty/);
    expect(inputLineHas(MENU, TEXT).why).toBe("a menu/prompt is open on screen");
    expect(inputLineHas(codexScreen("other"), TEXT).why).toBe("the input line holds different text");
    expect(inputLineStartsWith(claudeScreen(`${TEXT} more`), TEXT)).toBe(true);
    expect(inputLineStartsWith(claudeScreen(`hint ${TEXT}`), TEXT)).toBe(false);
  });
});

describe("typing a card into one of the app's terminals", () => {
  it("pastes the text alone, waits for it to show, then presses Enter once", async () => {
    const term = new Term();
    const { typed, entered } = await sendWith(term);
    expect(typed).toEqual({ ok: true, why: "", cleared: false, written: true });
    expect(entered).toEqual({ ok: true, why: "" });
    expect(term.writes).toEqual([PASTE_START + TEXT + PASTE_END, ENTER]);
    expect(term.submitted).toEqual([TEXT]);
  });

  it("clears a draft in the box first, so the card goes alone", async () => {
    const term = new Term();
    term.input = "half-written draft";
    const { typed } = await sendWith(term);
    expect(typed.cleared).toBe(true);
    expect(term.writes[0]).toBe(CLEAR_INPUT);
    expect(term.submitted).toEqual([TEXT]);
  });

  it("clears a long leftover in several bursts", async () => {
    const term = new Term();
    term.input = "x".repeat(50);
    term.clearsPerBurst = 20;
    await sendWith(term);
    expect(term.writes.filter((w) => w === CLEAR_INPUT).length).toBe(3);
    expect(term.submitted).toEqual([TEXT]);
  });

  it("types over a suggestion the clear can't remove, and needs the line to begin with the card", async () => {
    const term = new Term();
    term.input = "a suggestion ";
    term.stubborn = true;
    const { typed, entered } = await sendWith(term);
    expect(typed.ok).toBe(true);
    expect(entered).toEqual({ ok: false, why: "the input line holds other text as well" });
    expect(term.submitted).toEqual([]);
  });

  it("types nothing when the agent leaves the foreground while its box is cleared", async () => {
    const term = new Term();
    term.input = "draft";
    term.onClear = () => (term.front = false);
    const { typed } = await sendWith(term);
    expect(typed).toEqual({ ok: false, why: "claude left the foreground", cleared: true, written: false });
    expect(term.writes).toEqual([CLEAR_INPUT]);
  });

  it("waits for a paste drawn late instead of taking it for sent", async () => {
    const term = new Term();
    term.late = 4;
    const { typed } = await sendWith(term);
    expect(typed.ok).toBe(true);
    expect(term.submitted).toEqual([TEXT]);
  });

  it("presses Enter again when the agent took it as part of a long paste", async () => {
    const term = new Term();
    term.codex = true;
    term.swallowEnters = 1;
    await sendWith(term);
    expect(term.writes.filter((w) => w === ENTER).length).toBe(2);
    expect(term.submitted).toEqual([TEXT]);
  });

  it("presses no Enter when a menu opens after typing", async () => {
    const term = new Term();
    const writer = new TerminalWriter(term);
    expect((await writer.type(target, TEXT)).ok).toBe(true);
    term.menu = true;
    expect(await writer.submit(target)).toEqual({ ok: false, why: "a menu opened" });
    expect(term.writes).not.toContain(ENTER);
  });

  it("says why a session can't take text: outside the app, not in front, a menu, no input line", async () => {
    const term = new Term();
    const writer = new TerminalWriter(term);
    expect(await writer.problem({ ...target, tty: "ttys009" })).toBe("terminall-7 doesn't run in one of terminALL's "
      + "terminals, so terminALL can't type into it — open the session in terminALL, or send the prompt from its own window.");
    term.front = false;
    expect(await writer.problem(target)).toBe("claude is not in the foreground of ttys001.");
    term.front = true;
    term.menu = true;
    expect(await writer.problem(target)).toBe("A menu is open in terminall-7 — answer it first.");
    term.menu = false;
    expect(await writer.problem(target)).toBe("");
    expect(await writer.problem(backgroundTarget("claude", "/x"))).toContain("doesn't run in one of terminALL's terminals");
  });
});
