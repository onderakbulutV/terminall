"""Answers a question Claude Code shows on screen (see claude/questions.py), with the keys a person
would press. No UI code; the UI asks for confirmation before calling Answerer.answer().

Every answer is exactly one Enter: arrow keys move Claude's ❯ to the chosen row, text for a row that
takes it goes in as a bracketed paste (so it can't press keys), and the Enter that Terminal's
`do script` always adds confirms the row. Right before sending, the screen is read again: it must
still show the question the user saw, and the arrows are counted from where ❯ is at that moment."""
from __future__ import annotations

import time
from typing import Callable

from .claude.questions import Question, answerable, parse_question
from .claude.session import RAW_WAITING, Session
from .formatting import one_line
from .messaging import Outcome, Step, clean_command
from .store import Store
from .system.terminal_app import TerminalGateway

UP, DOWN = "\x1b[A", "\x1b[B"
PASTE_START, PASTE_END = "\x1b[200~", "\x1b[201~"
AFTER_SEND_READ = 0.8   # seconds before the screen is read again to report what the answer did


def answer_keys(q: Question, row: int, text: str = "") -> str:
    """The keys that pick `row` (the Enter is added by the send itself)."""
    moves = row - q.cursor
    keys = DOWN * moves if moves > 0 else UP * -moves
    text = clean_command(text)
    if text:
        keys += PASTE_START + text + PASTE_END
    return keys


class Answerer:
    """Answers the question on a session's screen. The UI asks for confirmation before calling answer()."""

    def __init__(self, store: Store, gateway: TerminalGateway, clock: Callable[[], float] = time.time,
                 sleep: Callable[[float], None] = time.sleep):
        self.store, self.gateway, self.clock, self.sleep = store, gateway, clock, sleep

    def answer(self, session: Session | None, seen: Question, row: int, text: str = "") -> Step:
        if not session or not session.live or session.tty in ("", "-"):
            return Step(Outcome("The session is not open — not answered", severity="error"))
        if not answerable(session.agent, seen):
            return Step(Outcome(f"terminALL can't answer this {session.agent.capitalize()} prompt yet — /focus opens "
                                "its window", severity="warning", timeout=6))
        if session.status != RAW_WAITING:
            return Step(Outcome(f"{session.name} is no longer waiting for an answer — not sent", severity="warning"))
        if not 0 <= row < len(seen.rows):
            return Step(Outcome("No such choice", severity="error"))
        if session.agent == "codex" and row != 0:
            # only "Yes, proceed" (a plain Enter) has been checked against Codex itself; its other choices
            # move through a menu where Esc cancels, so they are left to its window for now
            return Step(Outcome(f"From terminALL only “{seen.rows[0].title}” can be picked in Codex — /focus opens its "
                                "window for the other choices", severity="warning", timeout=7))
        choice = seen.rows[row]
        text = clean_command(text) if choice.takes_text else ""
        if choice.takes_text and not text:
            return Step(Outcome(f"“{choice.title}” needs your text — not answered", severity="warning"))
        tty, sid, name, color, agent, pid = session.tty, session.sid, session.name, session.color, session.agent, session.pid

        def work() -> Outcome:
            # the same session (process and window) must still be there, with its agent in the foreground
            with self.store.lock:
                now_s = self.store.find_session(sid)
            if not now_s or not now_s.live or now_s.tty != tty or now_s.pid != pid:
                return Outcome(f"{name} closed or moved to another window — not answered", severity="warning", timeout=8)
            if not self.gateway.agent_in_foreground(tty, agent):
                return Outcome(f"{tty}: {agent} is not in the foreground — not answered", severity="error", timeout=8)
            now = parse_question(self.store.question_screen(tty))
            if not now or now.fingerprint != seen.fingerprint:
                return Outcome(f"{name}: the question on screen changed — not answered. Check it and pick again.",
                               severity="warning", timeout=8)
            ok, msg = self.gateway.type_text(tty, answer_keys(now, row, text))
            if not ok:
                return Outcome(msg, severity="error", timeout=8)
            picked = choice.title + (f" · “{one_line(text, 60)}”" if text else "")
            self.store.add_flow(self.clock(), sid, name, "answer", one_line(picked, 80), color)
            self.store.request_question_rescan()
            self.sleep(AFTER_SEND_READ)
            after = parse_question(self.store.question_screen(tty))
            if after and after.fingerprint == seen.fingerprint:
                return Outcome(f"{name}: sent “{choice.title}”, but the question is still on screen",
                               severity="warning", timeout=7)
            return Outcome(f"↵ {name}: answered “{one_line(picked, 60)}”")

        return Step(Outcome(f"→ {name}: answering “{choice.title}”…", timeout=2), work)
