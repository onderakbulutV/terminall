"""Sends an approved card to its session, with the same safeguards as a message typed by hand, and
reports where it got to. No UI code.

One card at a time (a lock). Right before the text is typed, and again before the Enter that submits
it, the session must still be the approved one (pid, tty, provider, repository), its agent must own the
terminal and no menu may be open. Text already in its input box (a draft, or a hand-typed message
waiting for its second Enter) is cleared first, so the card is sent alone. A card is "delivered" only
once the session's own record shows a prompt equal to the card's text; anything less is "delivery
uncertain", for the user to review before trying again."""
from __future__ import annotations

import threading
import time
from typing import Callable

from ..claude.questions import parse_for
from ..claude.session import INPUT, WORKING
from ..messaging import ClaudeMessenger, input_line_has, input_line_starts_with, read_input_line
from ..store import Store
from ..system.terminal_app import TerminalGateway
from .drafts import (APPROVABLE, BLOCKED, DELIVERED, FAILED, IN_FLIGHT, SENDING, STAGED, SUBMITTED, UNCERTAIN,
                     Card, find_prompt)

SETTLE_READS = (0.5, 0.7, 1.0)    # pauses before each screen read after typing
LATE_READS = (1.0,) * 7           # more reads, for a long paste the agent draws late
ENTER_RECHECKS = (1.5, 2.5)       # after the Enter: if the text still waits in the box, press it again
CONFIRM_WAIT = 20.0               # seconds to wait for the session to record the prompt
CONFIRM_STEP = 1.0


def normalized(text: str) -> str:
    return " ".join((text or "").split())


class Dispatcher:
    def __init__(self, store: Store, gateway: TerminalGateway, messenger: ClaudeMessenger,
                 clock: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep,
                 confirm_wait: float = CONFIRM_WAIT):
        self.store, self.gateway, self.messenger = store, gateway, messenger
        self.clock, self.sleep, self.confirm_wait = clock, sleep, confirm_wait
        self.lock = threading.Lock()          # one dispatch at a time
        self._state = threading.Lock()        # guards card states between the page's clicks and the worker
        self.active: str | None = None        # the session being sent to right now
        self.on_change: Callable[[Card], None] = lambda card: None   # saves the inbox (inbox.py)

    # ---- approval
    def approve(self, card: Card, retry: bool = False, shown: tuple[str, str] | None = None,
                chain_rev: str = "") -> tuple[bool, str]:
        """Binds the card's exact prompt to its exact session and marks it for sending. Call dispatch()
        next (off the UI thread). A second click on a card on its way does nothing. shown: the prompt and
        session id the user approved on the page; the approval is refused when either has changed since.
        A card that was typed before needs retry=True, whatever happened to it since. chain_rev: the
        chain's current revision; a step whose chain was approved for another one is refused."""
        with self._state:
            if shown is not None and (shown[0] != card.prompt() or not card.target or shown[1] != card.target.sid):
                return False, "The card changed since it was shown — check it, then approve again."
            if card.sent_text and not retry and card.state not in IN_FLIGHT and card.state != DELIVERED:
                return False, "This card was typed into its session before: check the session, then choose Retry."
            if card.state in IN_FLIGHT:
                return False, "This card is already on its way."
            if card.state == DELIVERED:
                return False, "This card was delivered."
            if card.state == UNCERTAIN and not retry:
                return False, "It may already have arrived: check the session, then choose Retry."
            if card.chain and (not card.chain_mode or card.chain_rev != chain_rev):
                return False, "Approve the chain first: its steps and the sessions they go to."
            if card.after and not card.input:
                return False, "This step waits for the earlier step's answer."
            if card.state not in APPROVABLE and card.state != UNCERTAIN:
                return False, card.note or "This card isn't ready."
            if not card.target or not card.goal:
                return False, "Choose a session first."
            if card.target_lost and not card.sent_text:   # never another session in its place
                return False, card.target_lost
            card.approved = card.binding()
            card.set_state(SENDING, "Checking the session…", self.clock())
            return True, ""

    def busy_with(self, sid: str) -> bool:
        return self.active == sid

    # ---- sending
    def dispatch(self, card: Card) -> str:
        """Sends an approved card; returns its final state. Blocking: run it off the UI thread."""
        with self.lock:
            self.active = card.target.sid if card.target else None
            try:
                self._dispatch(card)
            except Exception as e:                       # never leave a card stuck "sending"
                self._set(card, FAILED, f"Unexpected error: {type(e).__name__}")
            finally:
                self.active = None
        return card.state

    def _set(self, card: Card, state: str, note: str):
        with self._state:
            card.set_state(state, note, self.clock())
        self.on_change(card)

    def _identity_problem(self, card: Card) -> str:
        """Is the approved session still the same one (open, same process, window, provider, repository)?"""
        t = card.target
        with self.store.lock:
            s = self.store.find_session(t.sid)
            if not s or not s.live:
                return f"{t.name} has closed."
            if (s.pid, s.tty, s.agent) != (t.pid, t.tty, t.agent):
                return f"{t.name} is no longer the session this card was approved for."
            if (self.store.git_root(s.cwd) or (s.cwd or "").rstrip("/")) != t.root:
                return f"{t.name} now works in another folder."
        return ""

    def _session_problem(self, card: Card) -> str:
        """Why the approved session can't take the text right now ("" when it can)."""
        t = card.target
        problem = self._identity_problem(card)
        if problem:
            return problem
        with self.store.lock:
            s = self.store.find_session(t.sid)
            if not s:
                return f"{t.name} has closed."
            status, doing = s.activity()
        if status == INPUT:
            return f"{t.name} is asking something ({doing}) — answer it first (q, or /focus)."
        if status == WORKING:
            return f"{t.name} is working — approve again when it is idle."
        if not self.gateway.agent_in_foreground(t.tty, t.agent):
            return f"{t.agent} is not in the foreground of {t.tty}."
        return ""

    def _dispatch(self, card: Card):
        t = card.target
        if card.approved != card.binding():
            return self._set(card, BLOCKED, "The prompt or the session changed after approval — approve it again.")
        problem = self._session_problem(card)
        if problem:
            return self._set(card, BLOCKED, problem + " Nothing was sent.")
        screen = self.gateway.read_screen(t.tty)
        if parse_for(t.agent, screen):
            return self._set(card, BLOCKED, f"A menu is open in {t.name} — answer it first. Nothing was sent.")
        state, shown = read_input_line(screen)
        if state in ("none", "menu"):
            why = "terminALL can't find its input line" if state == "none" else "a menu is open"
            return self._set(card, BLOCKED, f"In {t.name}, {why}. Nothing was sent.")

        text = card.prompt()
        with self.messenger.input_lock:              # a hand-typed send to it waits until this one is typed
            r = self.messenger.replace_draft(t.tty, t.agent, screen)
            if not r.ok:
                return self._set(card, BLOCKED, f"{t.name}'s input box already had text, which couldn't be cleared "
                                                f"({r.why}). Nothing was sent.")
            if r.cleared:
                if self.messenger.is_pending_for(t.sid):
                    self.messenger.pending = None    # the hand-typed text it was waiting for was cleared with the rest
                problem = self._identity_problem(card)
                if not problem and not self.gateway.agent_in_foreground(t.tty, t.agent):
                    problem = f"{t.agent} left the foreground."
                if problem:
                    return self._set(card, BLOCKED, f"{problem} The text that was in {t.name}'s input box was "
                                                     "cleared; nothing was sent.")
            self._mark(card, text)
            card.sending_text = text
            self.on_change(card)                     # on disk before anything reaches the terminal
            ok, msg = self.gateway.type_text(t.tty, text)
        if not ok:
            card.sending_text = ""
            cleared = " The text that was in its input box was cleared." if r.cleared else ""
            return self._set(card, FAILED, f"Couldn't type into {t.name}: {msg}.{cleared}")
        card.sent_text, card.sent_at, card.sending_text = text, self.clock(), ""
        self._set(card, STAGED, f"Typed into {t.name}'s input box" + (", in place of the text that was there."
                                                                       if r.cleared else "."))
        self.store.add_flow(self.clock(), t.sid, t.name, "dash", f"[{card.project}] {card.goal}"[:80])

        # Wait for the text to settle in the input box: the same on two reads in a row. An empty box is a
        # short message the agent ran on the typed Enter, once its record shows it; until then it may be a
        # long paste that the agent hasn't drawn yet (Codex can take a few seconds).
        submitted_at_once, shown, empty = False, None, 0
        for pause in SETTLE_READS + LATE_READS:
            self.sleep(pause)
            screen = self.gateway.read_screen(t.tty)
            if parse_for(t.agent, screen):
                return self._set(card, BLOCKED, f"A menu opened in {t.name} right after typing — nothing was "
                                                "submitted; the text may still be in its input box.")
            ready, why = input_line_has(screen, text)
            if ready:
                line = read_input_line(screen)[1]
                if line == shown:
                    break
                shown = line
                continue
            shown = None
            if why.startswith("input line is empty"):
                empty += 1
                if self._recorded_now(card):
                    submitted_at_once = True
                    break
        else:
            if shown is None and empty:
                submitted_at_once = True             # never seen waiting: look for it in the record below
            elif shown is None:
                return self._set(card, UNCERTAIN, f"Typed, but the text isn't on {t.name}'s input line — nothing "
                                                  "was submitted. Check the session before retrying.")
        if not submitted_at_once:
            self.store.refresh_sessions()
            problem = self._identity_problem(card)
            if not problem and not self.gateway.agent_in_foreground(t.tty, t.agent):
                problem = f"{t.agent} left the foreground."
            screen = self.gateway.read_screen(t.tty)
            if not problem and parse_for(t.agent, screen):
                problem = "A menu opened."
            if not problem and not input_line_has(screen, text)[0]:
                problem = "The input line changed."
            if not problem and r.kept and not input_line_starts_with(screen, text):
                problem = "The input line holds other text as well."
            if problem:
                return self._set(card, BLOCKED, f"{problem} Not submitted — the text is in {t.name}'s input box.")
            ok, msg = self.gateway.type_text(t.tty, "")
            if not ok:
                return self._set(card, UNCERTAIN, f"Couldn't press Enter in {t.name} ({msg}); the text is in its "
                                                  "input box.")
            # Codex can take an Enter that comes while it is still reading a long paste as part of the
            # paste: the text then waits in the box. Press it again, with the same checks, a few times.
            for pause in ENTER_RECHECKS:
                self.sleep(pause)
                screen = self.gateway.read_screen(t.tty)
                if parse_for(t.agent, screen) or not input_line_has(screen, text)[0]:
                    break                                    # submitted (or something else is on screen now)
                if self._identity_problem(card) or not self.gateway.agent_in_foreground(t.tty, t.agent):
                    break
                self.gateway.type_text(t.tty, "")
        self._set(card, SUBMITTED, f"Submitted to {t.name}; waiting for it to record the prompt.")
        self.store.add_flow(self.clock(), t.sid, t.name, "enter", "")
        if self._wait_for_record(card):
            return self._set(card, DELIVERED, f"{t.name} recorded the prompt.")
        if not self._linked_now(t.sid):
            return self._set(card, UNCERTAIN, f"Submitted, but terminALL can't see {t.name}'s history, so it can't "
                                              "confirm the prompt arrived. Check it with /focus before retrying.")
        self._set(card, UNCERTAIN, f"Submitted, but {t.name} hasn't recorded the prompt yet — check the session "
                                   "before retrying.")

    def _recorded_now(self, card: Card) -> bool:
        self.store.request_history_rescan()
        self.store.refresh()
        return self.recorded(card)

    def _linked_now(self, sid: str) -> bool:
        with self.store.lock:
            s = self.store.find_session(sid)
            return bool(s and s.main)

    def _mark(self, card: Card, text: str):
        """Notes where the session's record stands right before typing: prompts with the same text that
        are already there, and the record's latest time. Delivery and the answer are matched after it."""
        want = normalized(text)
        with self.store.lock:
            s = self.store.find_session(card.target.sid) if card.target else None
            turns = list(s.main.turns) if s and s.main else []
        card.sent_before = [ts for ts, role, t in turns if role == "user" and normalized(t) == want]
        card.sent_floor = max((ts for ts, _, _ in turns), default=0.0)

    def turns(self, card: Card) -> list:
        with self.store.lock:
            s = self.store.find_session(card.target.sid) if card.target else None
            return [list(t) for t in s.main.turns] if s and s.main else []

    def recorded(self, card: Card) -> bool:
        """Has the session recorded exactly this prompt, once, after the point it was sent at?"""
        return find_prompt(card, self.turns(card))[0] is not None

    def _wait_for_record(self, card: Card) -> bool:
        waited = 0.0
        while True:
            self.store.request_history_rescan()      # a first prompt creates the transcript or rollout
            self.store.request_terminal_rescan()     # and lets a Codex window be linked to it
            self.store.refresh()
            if self.recorded(card):
                return True
            if waited >= self.confirm_wait:
                return False
            self.sleep(CONFIRM_STEP)
            waited += CONFIRM_STEP
