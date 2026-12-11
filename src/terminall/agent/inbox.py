"""General Agent Chat's task cards, kept on disk so a restart doesn't lose them. No UI code.

One versioned JSON file next to the window's settings (agent-inbox.json). It is written whole and
atomically (a temporary file, fsync, rename) after every change, and before anything is typed into a
terminal, so the file always says what may have reached a session.

Loading is careful, never generous: drafts come back for review, with their approvals taken back; a
card that was being sent when terminALL stopped comes back as "delivery uncertain" (its session's
record decides, through the usual reconciliation); a chain approved to run automatically comes back
approved step by step only. Nothing is ever sent because terminALL restarted. A file that can't be
read is set aside (renamed .broken) and said so; the demo keeps nothing (no path)."""
from __future__ import annotations

import dataclasses
import itertools
import json
import os
import threading
import time

from . import drafts, missions as missions_module
from .drafts import CHAIN_AUTO, CHAIN_STEPS, DELIVERED, FAILED, IN_FLIGHT, NEEDS_INPUT, UNCERTAIN, Card, Target

VERSION = 1
KEEP = 60                 # cards kept (the newest); delivered ones go first
_FIELDS = {f.name for f in dataclasses.fields(Card)} - {"choices", "projects", "target"}
_TARGET = {f.name for f in dataclasses.fields(Target)}


def card_to_json(c: Card) -> dict:
    d = {k: getattr(c, k) for k in _FIELDS}
    d["log"] = [list(x) for x in c.log]
    d["target"] = dataclasses.asdict(c.target) if c.target else None
    return d


def card_from_json(d: dict) -> Card | None:
    """A card as it was saved, or None when the record is unusable. Unknown fields are ignored."""
    if not isinstance(d, dict) or not isinstance(d.get("id"), str) or not isinstance(d.get("goal"), str):
        return None
    defaults = Card(id=d["id"], project="", goal="")
    kw = {}
    for name in _FIELDS:
        value = d.get(name, getattr(defaults, name))
        want = type(getattr(defaults, name))
        if want is float and isinstance(value, int):
            value = float(value)
        if not isinstance(value, want):
            value = getattr(defaults, name)
        kw[name] = value
    kw["log"] = [tuple(x) for x in kw["log"] if isinstance(x, list) and len(x) == 3][-30:]
    t = d.get("target")
    if isinstance(t, dict) and _TARGET <= set(t):
        kw["target"] = Target(**{k: t[k] for k in _TARGET})
    return Card(**kw)


def restored(c: Card, now: float) -> Card:
    """What a saved card becomes after a restart: never approved, never on its way."""
    c.run_approvals = []
    if c.run_start and not c.run_changes:
        # its run was going when terminALL stopped: how the worktree ended was never looked at
        c.run_changes = {"state": "incomplete", "reason": "terminALL stopped before this run's end was recorded, "
                                                          "so what it changed in the worktree is unknown."}
    if c.state in IN_FLIGHT and drafts.is_background(c.target):
        # its run ended with terminALL (a run never outlives it): what it did is in the project
        c.sending_text = ""
        c.set_state(FAILED, "terminALL stopped while this ran in the background, which stopped the run too. Check "
                            "the project, then retry it or remove the card.", now)
    elif c.state in IN_FLIGHT:
        text = c.sent_text or c.sending_text
        c.sent_text, c.sending_text = text, ""
        if text:
            c.set_state(UNCERTAIN, "terminALL stopped while sending this card. Its session's record decides whether "
                                   "it arrived; check the session before trying again.", now)
        else:
            c.state, c.note = NEEDS_INPUT, ""
    c.sending_text = ""
    if c.chain_mode == CHAIN_AUTO:          # an automatic chain doesn't continue on its own after a restart
        c.chain_mode = CHAIN_STEPS
    if c.state not in IN_FLIGHT and c.state != DELIVERED:
        c.approved = ""
        if c.state != UNCERTAIN:
            c.state = NEEDS_INPUT
            drafts.check(c)
    return c


class Inbox:
    def __init__(self, path: str | None):
        self.path = path
        self.lock = threading.Lock()
        self.problems: list[str] = []
        self.missions: list = []          # the agents (missions.Mission) load() found, restored

    def load(self, now: float | None = None, read_only: bool = False) -> tuple[list[Card], list[dict]]:
        """The saved cards (restored for a fresh start) and requests. Never raises. read_only: a file that
        can't be read is left where it is (for --report)."""
        now = time.time() if now is None else now
        if not self.path or not os.path.exists(self.path):
            return [], []
        try:
            with open(self.path, encoding="utf-8") as fh:
                data = json.load(fh)
            if not isinstance(data, dict) or data.get("version") != VERSION or not isinstance(data.get("cards"), list):
                raise ValueError("not a version 1 inbox")
        except (OSError, ValueError) as e:
            if read_only:
                self.problems.append(f"The saved task cards couldn't be read ({type(e).__name__}).")
                return [], []
            broken = self.path + ".broken"
            try:
                os.replace(self.path, broken)
                where = f" It was kept as {os.path.basename(broken)}."
            except OSError:
                where = ""
            self.problems.append(f"The saved task cards couldn't be read ({type(e).__name__}); starting empty.{where}")
            return [], []
        cards = [c for c in (card_from_json(d) for d in data["cards"]) if c]
        skipped = len(data["cards"]) - len(cards)
        if skipped:
            self.problems.append(f"{skipped} saved task card(s) couldn't be read and were left out.")
        cards = [restored(c, now) for c in cards]
        ids = {c.id for c in cards}
        for c in cards:                      # a step whose earlier step is gone can never get its answer
            if c.after and c.after not in ids and not c.input and c.state != DELIVERED:
                c.chain_mode = ""
                c.set_state(drafts.WAITING, f"Step {c.step - 1} of this chain is no longer kept, so its answer can't "
                                            "be attached. Remove this step, or draft it again.", now)
        _bump_ids(cards)
        requests = [r for r in data.get("requests", []) if isinstance(r, dict)][-8:]
        saved = data.get("missions") if isinstance(data.get("missions"), list) else []
        found = [m for m in (missions_module.from_json(d) for d in saved) if m]
        if len(found) < len(saved):
            self.problems.append(f"{len(saved) - len(found)} saved agent(s) couldn't be read and were left out.")
        self.missions = [missions_module.restored(m) for m in found]
        missions_module.bump_ids(self.missions)
        return cards, requests

    def save(self, cards: list[Card], requests: list[dict], missions: list | None = None) -> None:
        """Writes everything, atomically and durably. A failure is noted once, not raised: the window
        keeps working, it just can't remember. An agent's current step is always kept."""
        if not self.path:
            return
        missions = list(missions or [])[:missions_module.KEEP]
        current = {m.card for m in missions if m.card}
        keep = sorted(cards, key=lambda c: (c.state != DELIVERED, c.sent_at or 0.0), reverse=True)[:KEEP]
        kept = {c.id for c in keep} | {c.id for c in cards if c.id in current}
        by_id = {c.id: c for c in cards}
        for c in list(keep):                 # a waiting step keeps the earlier steps it needs
            while c.after and c.after in by_id and c.after not in kept and not c.input:
                kept.add(c.after)
                c = by_id[c.after]
        data = {"version": VERSION, "saved": time.time(),
                "cards": [card_to_json(c) for c in cards if c.id in kept],
                "requests": [dict(r) for r in requests][-8:],
                "missions": [missions_module.to_json(m) for m in missions]}
        text = json.dumps(data, ensure_ascii=False, indent=1)
        with self.lock:
            try:
                folder = os.path.dirname(self.path) or "."
                os.makedirs(folder, exist_ok=True)
                tmp = self.path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as fh:
                    fh.write(text)
                    fh.flush()
                    os.fsync(fh.fileno())
                os.replace(tmp, self.path)
                fd = os.open(folder, os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
            except OSError as e:
                note = f"Task cards can't be saved ({e.strerror or e}); they last until the window closes."
                if note not in self.problems:
                    self.problems.append(note)


def _bump_ids(cards: list[Card]):
    """New cards get ids after the restored ones."""
    top = 0
    for c in cards:
        tail = c.id.rsplit("-", 1)[-1]
        if tail.isdigit():
            top = max(top, int(tail))
    current = next(drafts._ids)
    drafts._ids = itertools.count(max(top + 1, current))
