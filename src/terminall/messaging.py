"""Two-step sending from the message field, without any UI code.

Claude row:   1st Enter types the text into the session's input box (Claude treats it as a paste and
              doesn't submit it). Text already in the box (a draft, or text an earlier send typed) is
              cleared first, so the new text is sent alone. 2nd Enter, on an empty field, sends a lone
              Enter after checking the screen shows the text on Claude's input line.
Terminal row: 1st Enter only stages the command. 2nd Enter types it at the shell prompt, in place of
              anything already typed there, which runs it.

Every public method returns a `Step`: a notice to show at once and/or blocking work for a background
thread. The UI shows the notices and runs the work; this module never touches the UI."""
from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass
from typing import Callable

from . import config
from .claude.questions import parse_for
from .claude.session import INPUT, Session
from .formatting import one_line
from .store import Store
from .system.processes import AGENTS
from .system.terminal_app import CLEAR_LINES, TerminalGateway

PROMPT_CONFIRM_WINDOW = 8   # seconds within which a repeated Enter confirms sending to a session showing a prompt
SETTLE_READS = (0.4, 0.5, 0.6)  # after typing: pauses before each screen read that checks where the text went
LATE_READS = (1.0,) * 4         # more reads for a long text (a paste), which Codex can draw seconds late
LONG_TEXT = 800                 # characters from which a typed text arrives as a paste
# Claude shows a long paste (over 800 characters, or a few lines in a short window) as this pill
# instead of the text itself, so the text can't be found on screen
PASTE_PILL = re.compile(r"\[Pasted (?:text #\d+(?: \+\d+ lines?)?|Content \d+ chars)\]")   # Claude · Codex
INPUT_MARKS = ("❯", "›")              # the start of Claude Code's and Codex's input line
# what an empty input line shows: Codex's placeholder, and Claude's while messages wait in its queue
EMPTY_HINTS = ("Ask Codex to do anything", "Press up to edit queued messages")
CLEAR_READS = (0.3, 0.5, 0.8)   # after clearing the input box: pauses before each read that checks it is empty
# One burst of the clear keys erases about CLEAR_LINES lines. A longer text (an agent's step that wasn't submitted,
# say) takes more: bursts are sent one after another while each one leaves the box shorter, up to this many. The
# box it covers (60 lines) stays well within the 80 screen lines the input box is looked for in.
CLEAR_PASSES = 6


@dataclass
class Outcome:
    message: str = ""
    severity: str = "information"   # information | warning | error
    timeout: float = 4
    title: str | None = None
    restore_text: str | None = None  # put this text back into the field (sending failed)
    select_tty: str | None = None    # select this window's row once it appears
    restart: bool = False            # quit and start terminALL again


@dataclass
class Step:
    """What happens after Enter: a notice to show now and/or work to run off the UI thread."""
    notice: Outcome | None = None
    work: Callable[[], Outcome] | None = None
    clear_input: bool = False


def clean_command(text: str) -> str:
    """Single line; newlines and control characters are dropped."""
    text = text.replace("\r", " ").replace("\n", " ").replace("\t", " ")
    return "".join(ch for ch in text if ch.isprintable()).strip()


CLAUDE_HINT = re.compile(r'^Try ["“].*["”]$')     # what an empty Claude Code input line suggests


def read_input_line(screen: str) -> tuple[str, str]:
    """(state, text) of the input line at the bottom of a Claude Code or Codex screen. state is
    "none" (no input line), "menu" (the last ❯/› line is a menu option), "empty" (nothing typed, or
    only the hint an empty box shows) or "text"; text is what is on it, spaces collapsed."""
    lines = [ln for ln in screen.splitlines()[-80:] if ln.strip()]
    idx = max((i for i, ln in enumerate(lines) if ln.lstrip().startswith(INPUT_MARKS)), default=-1)
    if idx < 0:
        return "none", ""
    if re.match(r"^\s*[❯›]\s*\d+\.", lines[idx]):
        return "menu", lines[idx].strip()
    tail = []
    for ln in lines[idx: idx + 8]:
        if ln.strip().startswith(("⏵", "───")) or set(ln.strip()) <= set("─ ") or (tail and " · " in ln):
            break
        tail.append(ln)
    text = " ".join(" ".join(tail).replace("\xa0", " ").split()).lstrip("".join(INPUT_MARKS)).strip()
    if not text or text in EMPTY_HINTS or CLAUDE_HINT.match(text):
        return "empty", ""
    return "text", text


def input_box_text(screen: str) -> str:
    """All the input box at the bottom of the screen shows, line by line, down to the rule or footer under it:
    whether a clear took any of a long text shows here, also when only its last lines went."""
    lines = [ln for ln in screen.splitlines()[-80:] if ln.strip()]
    idx = max((i for i, ln in enumerate(lines) if ln.lstrip().startswith(INPUT_MARKS)), default=-1)
    out = []
    for ln in lines[idx:] if idx >= 0 else []:
        if ln.strip().startswith(("⏵", "───")) or set(ln.strip()) <= set("─ "):
            break
        out.append(ln.strip())
    return "\n".join(out)


def input_box_lines(screen: str) -> int:
    """How many lines the input box at the bottom of a Claude Code or Codex screen shows (0: none found)."""
    lines = [ln for ln in screen.splitlines()[-80:] if ln.strip()]
    idx = max((i for i, ln in enumerate(lines) if ln.lstrip().startswith(INPUT_MARKS)), default=-1)
    if idx < 0:
        return 0
    n = 0
    for ln in lines[idx:]:
        if ln.strip().startswith(("⏵", "───")) or set(ln.strip()) <= set("─ ") or (n and " · " in ln):
            break
        n += 1
    return n


def input_line_has(screen: str, text: str) -> tuple[bool, str]:
    """Is `text` waiting on the last '❯' line (Claude's input line) of the screen? -> (yes, reason if not).

    With a menu or permission prompt open, the last '❯' line is an option ("❯ 1. ..."); once the
    text has been submitted, the input line is empty. A long text shows up as a paste pill."""
    lines = [ln for ln in screen.splitlines()[-80:] if ln.strip()]
    idx = max((i for i, ln in enumerate(lines) if ln.lstrip().startswith(INPUT_MARKS)), default=-1)
    if idx < 0:
        return False, "input line not found"
    tail = []
    for ln in lines[idx: idx + 8]:
        if ln.strip().startswith(("⏵", "───")) or set(ln.strip()) <= set("─ ") or (tail and " · " in ln):
            break                     # Claude's box ends at a rule; Codex's footer is "model · folder · title"
        tail.append(ln)
    on_screen = "".join("".join(tail).split()).lstrip("".join(INPUT_MARKS))
    if any(on_screen == "".join(h.split()) for h in EMPTY_HINTS):
        on_screen = ""
    want = "".join(text.split())[:40]
    if want and want in on_screen:
        return True, ""
    if want and PASTE_PILL.search(" ".join(" ".join(tail).split())):
        return True, ""
    if re.match(r"^\s*[❯›]\s*\d+\.", lines[idx]):
        return False, "a menu/prompt is open on screen"
    if not on_screen:
        return False, "input line is empty — the message may have already run"
    return False, "the input line holds different text"


def input_line_starts_with(screen: str, text: str) -> bool:
    """Does the input line begin with `text` (or show it as a paste pill)? Stricter than input_line_has:
    other text in front of it fails."""
    state, shown = read_input_line(screen)
    if state != "text":
        return False
    if PASTE_PILL.fullmatch(shown):
        return True
    want = "".join(text.split())[:200]
    return bool(want) and "".join(shown.split()).startswith(want)


@dataclass
class Replaced:
    """What clearing an input box before typing came to. ok: the new text can be typed. cleared: text that
    was in the box is gone. kept: the box showed text that the clear didn't change — a suggestion or a
    hint, which typing replaces; the Enter then needs the line to begin with the new text."""
    ok: bool
    why: str = ""
    cleared: bool = False
    kept: bool = False


@dataclass
class _Pending:
    key: str      # row key (session id or terminal key)
    tty: str
    name: str
    text: str
    ts: float
    strict: bool = False   # the Enter needs the input line to begin with the text (input_line_starts_with)


class ClaudeMessenger:
    def __init__(self, store: Store, gateway: TerminalGateway, clock: Callable[[], float] = time.time,
                 sleep: Callable[[float], None] = time.sleep):
        self.store, self.gateway, self.clock, self.sleep = store, gateway, clock, sleep
        self.pending: _Pending | None = None              # text typed into a session, waiting for the 2nd Enter
        self._confirm: tuple[str, str, float] | None = None  # (sid, text, time) of a send needing confirmation
        # held from reading an input box to typing into it, by hand-typed sends and task cards alike
        self.input_lock = threading.Lock()

    def is_pending_for(self, key: str | None) -> bool:
        return bool(self.pending) and self.pending.key == key

    def cancel(self) -> Outcome | None:
        self._confirm = None
        if not self.pending:
            return None
        name, self.pending = self.pending.name, None
        return Outcome(f"Cancelled. Note: the text is still in {name}'s input box "
                       "(you can delete or edit it there).", severity="warning", timeout=6)

    def submit(self, session: Session | None, text: str) -> Step:
        if not text:
            return self._submit_pending(session) if self.pending else Step()
        if not session or not session.live or session.tty == "-":
            return Step(Outcome("The selected session is not open — not sent", severity="error"))
        status, doing = session.activity()
        now = self.clock()
        if status == INPUT and not session.is_claude:
            return Step(Outcome(f"{session.name} is asking something ({doing}) — answer it in its window first "
                                "(/focus). Not sent.", severity="warning", timeout=8))
        if status == INPUT:
            c = self._confirm
            if not (c and c[0] == session.sid and c[1] == text and now - c[2] < PROMPT_CONFIRM_WINDOW):
                self._confirm = (session.sid, text, now)
                return Step(Outcome(f"{session.name} may be showing a prompt ({doing}). Text + Enter could pick "
                                    "an option there. Press Enter again to send anyway.", severity="warning", timeout=8))
        self._confirm = None
        sid, tty, name, color, agent = session.sid, session.tty, session.name, session.color, session.agent

        def work() -> Outcome:
            with self.input_lock:
                screen = self.gateway.read_screen(tty)
                if agent != "claude" and parse_for(agent, screen):
                    # Codex's menus pick an option on a single letter ("y" runs the command): never type into one
                    return Outcome(f"{name}: a menu is open on screen — not sent. Answer it in its window first (/focus).",
                                   severity="warning", timeout=8, restore_text=text)
                r = self.replace_draft(tty, agent, screen)
                if not r.ok:
                    return Outcome(f"{name}: its input box already had text, which couldn't be cleared ({r.why}) — "
                                   "nothing was sent.", severity="error", timeout=8, restore_text=text)
                if r.cleared and self.pending and self.pending.key == sid:
                    self.pending = None              # the text it was waiting to submit was cleared with the rest
                ok, msg = self._type(tty, text, agent)
            if not ok:
                if r.cleared:
                    msg = f"The text that was in {name}'s input box was cleared, but your message couldn't be typed: {msg}"
                return Outcome(msg, severity="error", timeout=8, restore_text=text)
            replaced = " The text that was in its input box was cleared first." if r.cleared else ""
            self.store.add_flow(self.clock(), sid, name, "dash", one_line(text, 80), color)
            if not (self.pending and self.pending.key == sid) and self._submitted_at_once(tty, text):
                self.store.add_flow(self.clock(), sid, name, "enter", "", color)
                return Outcome(f"↵ {name}: submitted right away (Claude runs short messages on the first Enter).{replaced}",
                               timeout=6 if replaced else 4)
            self._arm(sid, tty, name, text, strict=r.kept)
            return Outcome(f"→ {name}: typed into the input box — press Enter again to submit.{replaced}",
                           timeout=6 if replaced else 5)

        return Step(Outcome(f"→ {name} ({tty}) sending…", timeout=2), work, clear_input=True)

    def _submit_pending(self, session: Session | None) -> Step:
        a = self.pending
        if self.clock() - a.ts > config.PENDING_SEND_TIMEOUT:
            self.pending = None
            return Step(Outcome("The pending text is older than 2 minutes — Enter not sent, for safety. "
                                "Submit it from the terminal or type it again.", severity="warning", timeout=7))
        if not session or session.sid != a.key:
            return Step(Outcome("The selected session changed — select that session first to submit", severity="warning"))
        if not session.live:
            self.pending = None
            return Step(Outcome("Session closed", severity="error"))
        status, doing = session.activity()
        if status == INPUT:
            return Step(Outcome(f"{session.name} is showing a prompt ({doing}). Enter would pick an option there — "
                                "not sent. Answer it in the terminal.", severity="error", timeout=8))
        if self._prompt_ran(session, a):
            self.pending = None
            return Step(Outcome(f"{session.name}: the message has already run"))
        self.pending = None
        tty, name, sid, color, text = session.tty, session.name, session.sid, session.color, a.text
        agent = session.agent

        def work() -> Outcome:
            screen = self.gateway.read_screen(tty)
            ready, why = input_line_has(screen, text)
            if ready and a.strict and not input_line_starts_with(screen, text):
                ready, why = False, "the input line holds other text as well"
            if not ready:
                return Outcome(f"{name}: Enter not sent — {why}.", severity="warning", timeout=7)
            ok, msg = self._type(tty, "", agent)
            if not ok:
                return Outcome(msg, severity="error", timeout=8)
            self.store.add_flow(self.clock(), sid, name, "enter", "", color)
            return Outcome(f"↵ {name}: submitted")

        return Step(work=work)

    def _submitted_at_once(self, tty: str, text: str) -> bool:
        """Claude submits a short typed message on the Enter that `do script` adds, but keeps a longer
        one (a paste) in its input box. Reads the screen a few times: the text still waiting on the
        input line means it wasn't submitted; an input line that stays empty means it was."""
        # a long text is a paste, which Codex can take a few seconds to draw: keep looking a little longer
        for pause in SETTLE_READS + (LATE_READS if len(text) > LONG_TEXT else ()):
            self.sleep(pause)
            ready, why = input_line_has(self.gateway.read_screen(tty), text)
            if ready:
                return False
            if not why.startswith("input line is empty"):
                return False      # a menu, other text or no input line: leave it to the 2nd Enter's check
        return True

    @staticmethod
    def _prompt_ran(session: Session, a: _Pending) -> bool:
        """The transcript shows this text as a new prompt (it was submitted without our Enter)."""
        if not session.main:
            return False
        want = one_line(a.text, 160)
        return any(e.kind == "prompt" and not e.agent and e.ts >= a.ts - 1 and e.text == want
                   for e in session.main.events[-20:])

    def replace_draft(self, tty: str, agent: str, screen: str | None = None) -> Replaced:
        """Empties the session's input box when it shows text, before a new message is typed there: a
        draft, a paste or text an earlier send typed would otherwise go out with it. Nothing is submitted,
        and the box is read again until it shows empty. Hold input_lock from the read to the typing."""
        screen = self.gateway.read_screen(tty) if screen is None else screen
        state, before = read_input_line(screen)
        if state != "text":
            return Replaced(True)                # empty, a menu or no input line: the caller's checks decide
        most = CLEAR_LINES * CLEAR_PASSES
        if input_box_lines(screen) > most:
            return Replaced(False, f"it shows more than {most} lines, more than terminALL clears safely; clear it there")
        if not self.gateway.agent_in_foreground(tty, agent):
            return Replaced(False, f"{agent} is not in the foreground")
        box = input_box_text(screen)
        for burst in range(CLEAR_PASSES):
            if burst and not self.gateway.agent_in_foreground(tty, agent):
                return Replaced(False, f"{agent} left the foreground")
            ok, msg = self.gateway.clear_input(tty)
            if not ok:
                return Replaced(False, msg)
            last = box
            for pause in CLEAR_READS:
                self.sleep(pause)
                screen = self.gateway.read_screen(tty)
                if parse_for(agent, screen):
                    return Replaced(False, "a menu opened")
                state, shown = read_input_line(screen)
                if state == "empty":
                    return Replaced(True, cleared=True)
                if state != "text":
                    return Replaced(False, "a menu opened" if state == "menu" else "its input line can't be found")
                box = input_box_text(screen)
                if box != last:
                    break                        # some of it went: another burst takes the rest
            else:
                if burst == 0 and shown == before:   # nothing could be deleted: a suggestion, which typing replaces
                    return Replaced(True, kept=True)
                return Replaced(False, "some of it is still there")   # it stopped getting shorter
        return Replaced(False, "some of it is still there")

    def _type(self, tty: str, text: str, agent: str = "claude") -> tuple[bool, str]:
        """Types into a session's tab, but only while its agent (claude, codex) owns the foreground (never the shell)."""
        if not tty or tty == "-":
            return False, "This session's terminal is unknown"
        if not self.gateway.agent_in_foreground(tty, agent):
            return False, f"{tty}: {agent} is not in the foreground — not sent (so it can't reach the shell)"
        ok, msg = self.gateway.type_text(tty, text)
        return (True, "sent") if ok else (False, msg)

    def _arm(self, sid: str, tty: str, name: str, text: str, strict: bool = False):
        # the new text replaced whatever an earlier send left in the box (replace_draft)
        self.pending = _Pending(sid, tty, name, text, self.clock(), strict)


class TerminalMessenger:
    def __init__(self, store: Store, gateway: TerminalGateway, own_tty: str | None = None,
                 clock: Callable[[], float] = time.time):
        self.store, self.gateway, self.own_tty, self.clock = store, gateway, own_tty, clock
        self.pending: _Pending | None = None   # staged command, waiting for the 2nd Enter

    def is_pending_for(self, key: str | None) -> bool:
        return bool(self.pending) and self.pending.key == key

    def cancel(self) -> Outcome | None:
        if not self.pending:
            return None
        self.pending = None
        return Outcome("Terminal command cancelled (not run).")

    def submit(self, key: str, terminal: dict | None, text: str) -> Step:
        if not text:
            return self._run_pending(key, terminal)
        if not terminal:
            return Step(Outcome("The selected terminal is closed", severity="error"))
        self.pending = _Pending(key, terminal["tty"], terminal["label"], text, self.clock())
        warn = f" {terminal['cmd']} is running — the text will go to it." if not terminal["idle"] else ""
        return Step(Outcome(f"Confirmed: “{one_line(text, 60)}” → ⌨ {terminal['label']}. "
                            f"Press Enter on an empty field to run.{warn}",
                            severity="warning" if warn else "information", timeout=6), clear_input=True)

    def _run_pending(self, key: str, terminal: dict | None) -> Step:
        a = self.pending
        if not a or a.key != key:
            return Step()
        self.pending = None
        if self.clock() - a.ts > config.PENDING_SEND_TIMEOUT:
            return Step(Outcome("The confirmation is older than 2 minutes — not run. Type the command again.",
                                severity="warning"))
        if not terminal or terminal["tty"] != a.tty:
            return Step(Outcome("Terminal closed — not run", severity="error"))

        def work() -> Outcome:
            ok, msg = self.run(a.tty, a.text)
            if not ok:
                return Outcome(msg, severity="error", timeout=8)
            self.store.add_flow(self.clock(), key, f"⌨ {a.name}", "tcmd", one_line(a.text, 80), config.TERMINAL_COLOR)
            self.store.request_terminal_rescan()
            return Outcome(f"⌘ ⌨ {a.name}: ran “{one_line(a.text, 50)}”")

        return Step(work=work)

    def run(self, tty: str, text: str) -> tuple[bool, str]:
        """Types a command at the terminal's prompt, in place of anything already typed there, and runs it,
        unless it is terminALL's own window or a Claude Code or Codex session."""
        procs = self.gateway.tty_commands(tty)
        if not procs:
            return False, f"{tty} is no longer open"
        if tty == self.own_tty:
            return False, "this is terminALL's own window — not sent"
        agent = next((n for a in procs for n in AGENTS if a.split()[0].rsplit("/", 1)[-1].lstrip("-") == n), None)
        if agent:
            return False, f"{agent.capitalize()} is now running in this terminal — select its row in the table"
        if self.gateway.shell_in_foreground(tty):
            ok, msg = self.gateway.type_command(tty, text)   # in place of anything already typed at the prompt
        else:
            ok, msg = self.gateway.type_text(tty, text)      # a program is running there: the text goes to it
        return (True, "ran") if ok else (False, msg)
