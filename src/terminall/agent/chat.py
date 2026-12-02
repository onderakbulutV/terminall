"""General Agent Chat: drafts task cards from a request, lets the user edit, retarget and approve
them, and sends approved cards one by one. No UI code: the bridge calls these methods and the page
draws view(). Drafting and editing have no side effects on terminals; only dispatch types."""
from __future__ import annotations

import threading
import time
from typing import Callable

from ..claude.session import AGENT_LABEL
from ..formatting import one_line, short_path
from ..messaging import ClaudeMessenger
from ..store import Store
from ..system.terminal_app import TerminalGateway
from . import drafts
from .dispatch import Dispatcher
from .drafts import AWAITING, BLOCKED, DELIVERED, FAILED, IN_FLIGHT, NEEDS_INPUT, UNCERTAIN, Card
from .providers import ProviderError, validate

MAX_REQUEST = 4000


class AgentChat:
    def __init__(self, store: Store, gateway: TerminalGateway, messenger: ClaudeMessenger,
                 provider_factory: Callable[[], object], clock: Callable[[], float] = time.time,
                 sleep: Callable[[float], None] = time.sleep, confirm_wait: float | None = None,
                 rules: Callable[[], str] = lambda: ""):
        """provider_factory: returns the provider to draft with (asked again for every request, so a
        changed setting or key applies at once). rules: the text added to every new card's prompt."""
        self.store, self.clock = store, clock
        self.provider_factory = provider_factory
        self.rules = rules
        kw = {} if confirm_wait is None else {"confirm_wait": confirm_wait}
        self.dispatcher = Dispatcher(store, gateway, messenger, clock=clock, sleep=sleep, **kw)
        self.lock = threading.RLock()
        self.cards: list[Card] = []
        self.requests: list[dict] = []        # {ts, text, questions, error}
        self.drafting = False

    # ---- drafting (no side effects on terminals)
    def draft(self, request: str) -> dict:
        """Asks the provider for tasks and adds a card per task. Blocking: run it off the UI thread."""
        request = " ".join((request or "").split())[:MAX_REQUEST]
        if not request:
            return {"error": "Write a request first."}
        with self.lock:
            if self.drafting:
                return {"error": "Still drafting the previous request."}
            self.drafting = True
            entry = {"ts": self.clock(), "text": request, "questions": [], "error": ""}
            self.requests.append(entry)
        try:
            with self.store.lock:
                known = drafts.projects(self.store)
            names = sorted({p.name for p in known})
            try:
                plan = validate(self.provider_factory().plan(request, names), names)
            except ProviderError as e:
                entry["error"] = str(e)
                return {"error": str(e)}
            cards = []
            rules = drafts.one(self.rules())
            for t in plan.tasks:
                card = drafts.new_card(t["project"], t["goal"], t["changes"], t["constraints"], t["acceptance"],
                                       t["assumptions"], t["source"])
                card.rules = rules
                drafts.route(card, known)
                cards.append(card)
            with self.lock:
                self.cards = cards + self.cards
                entry["questions"] = plan.questions
            return {"cards": len(cards), "questions": plan.questions}
        finally:
            self.drafting = False

    # ---- review
    def find(self, card_id: str) -> Card | None:
        return next((c for c in self.cards if c.id == card_id), None)

    def edit(self, card_id: str, fields: dict) -> dict:
        with self.lock:
            card = self.find(card_id)
            if not card:
                return {"error": "No such card."}
            if card.state in IN_FLIGHT or card.state == DELIVERED:
                return {"error": "This card was already sent — draft a new one to change it."}
            bad = drafts.edit(card, fields if isinstance(fields, dict) else {})
            return {"ok": True, "rejected": bad}

    def choose_project(self, card_id: str, root: str) -> dict:
        """Picks the card's project by its folder (two repositories can share a name)."""
        with self.lock, self.store.lock:
            card = self.find(card_id)
            known = drafts.projects(self.store)
            project = next((p for p in known if p.root == root), None)
            if not card or not project or card.state in IN_FLIGHT or card.state == DELIVERED:
                return {"error": "Can't change this card's project."}
            drafts.place(card, project)
            return {"ok": True}

    def choose_target(self, card_id: str, sid: str) -> dict:
        with self.lock, self.store.lock:
            card = self.find(card_id)
            if not card or card.state in IN_FLIGHT or card.state == DELIVERED:
                return {"error": "Can't change this card's session."}
            known = drafts.projects(self.store)
            drafts.refresh_choices(card, known)
            target = next((t for t in card.choices if t.sid == sid), None)
            if not target:
                return {"error": "That session can't take this card (closed, or in another project)."}
            card.target = target
            card.approved = ""
            card.state = NEEDS_INPUT
            drafts.check(card)
            return {"ok": True}

    def remove(self, card_id: str) -> dict:
        with self.lock:
            card = self.find(card_id)
            if not card or card.state in IN_FLIGHT:
                return {"error": "A card on its way can't be removed."}
            self.cards.remove(card)
            return {"ok": True}

    # ---- approval and dispatch
    def approve(self, card_id: str, retry: bool = False, shown: tuple[str, str] | None = None) -> tuple[bool, str, Card | None]:
        """Marks one card for sending. shown: (prompt, session id) as the page showed them; a card that
        changed since isn't approved. The caller runs send(card) off the UI thread."""
        with self.lock:
            card = self.find(card_id)
            if not card:
                return False, "No such card.", None
            ok, why = self.dispatcher.approve(card, retry=retry, shown=shown)
            return ok, why, card if ok else None

    def approve_ready(self, shown: dict[str, tuple[str, str]] | None = None) -> list[Card]:
        """The cards awaiting approval, marked for sending (an explicit "approve all ready"). shown: card
        id -> (prompt, session id) as the page showed them; only those cards, and only unchanged ones."""
        out = []
        with self.lock:
            for card in self.cards:
                if card.state != AWAITING or card.sent_text:
                    continue
                if shown is not None and card.id not in shown:
                    continue
                if self.dispatcher.approve(card, shown=shown.get(card.id) if shown is not None else None)[0]:
                    out.append(card)
        return out

    def send(self, card: Card) -> str:
        return self.dispatcher.dispatch(card)

    def busy_with(self, sid: str | None) -> bool:
        """A card is being typed into this session (a hand-typed send must wait)."""
        return bool(sid) and (self.dispatcher.busy_with(sid) or any(
            c.target and c.target.sid == sid and c.state in IN_FLIGHT for c in self.cards))

    # ---- what the page shows
    def view(self) -> dict:
        with self.lock, self.store.lock:
            known = drafts.projects(self.store)
            for card in self.cards:
                if card.state not in IN_FLIGHT and card.state != DELIVERED:
                    drafts.refresh_choices(card, known)
            cards = [self._card_json(c) for c in self.cards]
        return {"cards": cards, "drafting": self.drafting,
                "requests": [{"time": time.strftime("%H:%M", time.localtime(r["ts"])), "text": r["text"],
                              "questions": r["questions"], "error": r["error"]} for r in self.requests[-8:]],
                "ready": sum(1 for c in self.cards if c.state == AWAITING and not c.sent_text)}

    def _card_json(self, c: Card) -> dict:
        t = c.target
        progress = None
        if t and c.state in (DELIVERED, UNCERTAIN) + IN_FLIGHT:
            s = self.store.find_session(t.sid)
            replies = [x for x in (s.main.turns if s and s.main else []) if x[1] == "assistant" and x[0] > c.sent_at]
            progress = {"status": s.activity()[0] if s else "closed",
                        "doing": one_line(s.activity()[1], 120) if s else "",
                        "replies": len(replies),
                        "last": one_line(replies[-1][2], 200) if replies else ""}
        return {
            "id": c.id, "project": c.project, "root": short_path(c.root) if c.root else "",
            "goal": c.goal, "changes": c.changes, "constraints": c.constraints, "acceptance": c.acceptance,
            "assumptions": c.assumptions, "source": c.source,
            "target": {"sid": t.sid, "label": t.label, "provider": AGENT_LABEL.get(t.agent, t.agent),
                       "linked": t.linked} if t else None,
            "choices": [{"sid": x.sid, "label": x.label} for x in c.choices],
            "projects": [{"root": p.root, "label": f"{p.name} — {short_path(p.root)}"} for p in c.projects],
            "state": c.state, "note": c.note, "prompt": c.prompt(),
            "sent": c.sent_text,
            "approvable": not c.sent_text and c.state in (AWAITING, BLOCKED, FAILED),
            "retry": bool(c.sent_text) and c.state in (AWAITING, BLOCKED, FAILED, UNCERTAIN),
            "editable": c.state not in IN_FLIGHT and c.state != DELIVERED,
            "progress": progress,
            "log": [{"time": time.strftime("%H:%M:%S", time.localtime(ts)), "state": st, "note": note}
                    for ts, st, note in c.log[-8:]],
        }
