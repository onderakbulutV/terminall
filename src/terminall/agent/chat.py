"""General Agent Chat: drafts task cards from a request, lets the user edit, retarget and approve
them, and sends approved cards one by one. No UI code: the bridge calls these methods and the page
draws view(). Drafting and editing have no side effects on terminals; only dispatch types."""
from __future__ import annotations

import dataclasses
import os
import threading
import time
from dataclasses import dataclass
from typing import Callable

from .. import git
from ..claude.session import AGENT_LABEL, RAW_IDLE, RAW_SHELL
from ..formatting import one_line, short_path
from ..messaging import ClaudeMessenger
from ..store import Store
from ..system.terminal_app import TerminalGateway
from . import drafts
from .dispatch import Dispatcher
from .drafts import (ASKING, AWAITING, BLOCKED, CHAIN_AUTO, CHAIN_STEPS, DELIVERED, FAILED, IN_FLIGHT, NEEDS_INPUT,
                     RUNNING, UNCERTAIN, WAITING, Card, is_background)
from .inbox import Inbox
from .providers import ProviderError, validate
from .runs import Activity, Approval, BackgroundRun, Finished, Message, Resolved, RunError, Runner, Started

MAX_REQUEST = 4000


def tidy_request(text: str) -> str:
    """The request as written, paragraphs and lists kept: trailing spaces and runs of blank lines go,
    and nothing that could press keys stays (it is only sent to whoever drafts, never typed)."""
    lines = []
    for line in (text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = "".join(ch for ch in line.replace("\t", "    ") if ch.isprintable()).rstrip()
        if line or (lines and lines[-1]):
            lines.append(line)
    return "\n".join(lines).strip()
# how the turn after a delivered prompt stands in its session (AgentChat._turn)
DONE, BUSY, UNSEEN, CLOSED, AMBIGUOUS, INTERRUPTED, SILENT = (
    "done", "busy", "unseen", "closed", "ambiguous", "interrupted", "silent")
# a turn that won't go on by itself, so the chain waits for you. A delivered step's prompt that its session's
# record no longer shows (unseen) is one too: nothing would ever end that wait.
STOPPED = (CLOSED, AMBIGUOUS, INTERRUPTED, SILENT, UNSEEN)
SETTLED = 3.0         # seconds an earlier step's session must stay idle before its answer is taken
QUIET = 60.0          # seconds idle with no answer before the next step says so
RUN_LOG = 40          # entries of a background run's activity kept on its card


@dataclass
class Hold:
    """A project folder held by one background run, from before it starts until its processes have
    ended: two runs in one folder would edit the same files and switch branches under each other."""
    card: str                          # the card whose run holds it
    attempt: int                       # which start of that card (a late event of an earlier one frees nothing)
    run: BackgroundRun | None = None   # None while it is being created
    leftover: bool = False             # the run is over but some of its processes outlived being stopped
    unverified: bool = False           # ...or whether they all ended couldn't be checked (held while terminALL runs)


def folder_key(root: str) -> str:
    """One name per folder, however it was reached (a link, a trailing slash)."""
    return os.path.realpath(root.rstrip("/") or "/")


class AgentChat:
    def __init__(self, store: Store, gateway: TerminalGateway, messenger: ClaudeMessenger,
                 provider_factory: Callable[[], object], clock: Callable[[], float] = time.time,
                 sleep: Callable[[float], None] = time.sleep, confirm_wait: float | None = None,
                 rules: Callable[[], str] = lambda: "", inbox: Inbox | None = None, runner: Runner | None = None):
        """provider_factory: returns the provider to draft with (asked again for every request, so a
        changed setting or key applies at once). rules: the text added to every new card's prompt.
        inbox: where the cards are kept across restarts (None: only until the window closes).
        runner: starts background runs (the real agents by default; tests and the demo pass fakes)."""
        self.store, self.clock = store, clock
        self.provider_factory = provider_factory
        self.rules = rules
        kw = {} if confirm_wait is None else {"confirm_wait": confirm_wait}
        self.dispatcher = Dispatcher(store, gateway, messenger, clock=clock, sleep=sleep, **kw)
        self.lock = threading.RLock()
        self.cards: list[Card] = []
        self.requests: list[dict] = []        # {ts, text, questions, error}
        self.drafting = False
        self.drafted: dict[str, dict] = {}     # request id -> how its drafting ended (the latest few)
        self._idle_since: dict[str, float] = {}   # card id -> when its session was first seen idle after it
        self._last_turn: dict[str, str] = {}      # a chain's last card id -> how its turn stood when last looked at
        self.runner = runner or Runner()
        self.runs: dict[str, BackgroundRun] = {}  # card id -> its background run, while it works
        self._stopping: set[str] = set()           # card ids whose run the user stopped
        self.held: dict[str, Hold] = {}           # project folder (folder_key) -> the run that holds it
        self._attempts = 0
        self.notices: list[tuple[str, Card]] = []  # ("approval" | "finished", card) for the window to tell
        self.inbox = inbox or Inbox(None)
        self.cards, self.requests = self.inbox.load(clock())
        self.missions = list(self.inbox.missions)   # the agents (missions.py), run by supervisor.Agents
        self.dispatcher.on_change = lambda card: self.save()

    def _known(self) -> list[drafts.Project]:
        """The projects and the sessions that can take a card, background runs included. Store lock held."""
        return drafts.projects(self.store, self.runner.available())

    def save(self):
        with self.lock:
            cards, requests = list(self.cards), [dict(r) for r in self.requests]
            missions = [dataclasses.replace(m, messages=list(m.messages)) for m in self.missions]
        self.inbox.save(cards, requests, missions)

    # ---- drafting (no side effects on terminals)
    def draft(self, request: str, rid: str = "") -> dict:
        """Asks the provider for tasks and adds a card per task. Blocking: run it off the UI thread. rid:
        the window's id for this request; how it ended (worked or not) is kept under it in `drafted`, set
        before `drafting` turns off, whatever ended it."""
        request = tidy_request(request)
        if not request:
            return self._drafted(rid, {"error": "Write a request first."})
        if len(request) > MAX_REQUEST:
            return self._drafted(rid, {"error": f"The request is {len(request):,} characters; the limit is "
                                                f"{MAX_REQUEST:,}. Shorten it, or split it into two requests."})
        with self.lock:
            if self.drafting:
                return self._drafted(rid, {"error": "Still drafting the previous request."})
            self.drafting = True
            entry = {"ts": self.clock(), "text": request, "questions": [], "error": ""}
            self.requests.append(entry)
        result: dict = {"error": "Drafting stopped unexpectedly."}
        try:
            with self.store.lock:
                known = self._known()
            names = sorted({p.name for p in known})
            try:
                plan = validate(self.provider_factory().plan(request, names), names)
            except ProviderError as e:
                entry["error"] = str(e)
                result = {"error": str(e)}
                return result
            cards = []
            rules = drafts.one(self.rules())
            for t in plan.tasks:
                card = drafts.new_card(t["project"], t["goal"], t["changes"], t["constraints"], t["acceptance"],
                                       t["assumptions"], t["source"])
                card.rules = rules
                card.agent = t.get("agent") if t.get("agent") in ("claude", "codex") else ""
                after = t.get("after", -1)
                if isinstance(after, int) and 0 <= after < len(cards):        # a later step of a chain
                    prev = cards[after]
                    prev.chain = prev.chain or "chain-" + prev.id
                    prev.step = prev.step or 1
                    card.chain, card.step, card.after = prev.chain, prev.step + 1, prev.id
                drafts.route(card, known)
                cards.append(card)
            with self.lock:
                self.cards = cards + self.cards
                entry["questions"] = plan.questions
            result = {"cards": len(cards), "questions": plan.questions}
            return result
        except Exception as e:                       # (only its type is kept: requests are saved)
            entry["error"] = (f"Drafting failed unexpectedly ({type(e).__name__}). Your request is still in the "
                              "field: try again, or check the drafting settings in Settings › Agent.")
            result = {"error": entry["error"]}
            return result
        finally:
            self._drafted(rid, result)
            self.drafting = False
            self.save()

    def _drafted(self, rid: str, result: dict) -> dict:
        """Keeps how the request `rid` ended, for the window to match with the request it sent."""
        if rid:
            with self.lock:
                self.drafted[rid] = {"ok": not result.get("error"), "error": result.get("error", "")}
                for old in list(self.drafted)[:-8]:
                    del self.drafted[old]
        return result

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
            self._unapprove_chain(card)
        self.save()
        return {"ok": True, "rejected": bad}

    def choose_project(self, card_id: str, root: str) -> dict:
        """Picks the card's project by its folder (two repositories can share a name)."""
        with self.lock, self.store.lock:
            card = self.find(card_id)
            known = self._known()
            project = next((p for p in known if p.root == root), None)
            if not card or not project or card.state in IN_FLIGHT or card.state == DELIVERED:
                return {"error": "Can't change this card's project."}
            drafts.place(card, project)
            self._unapprove_chain(card)
        self.save()
        return {"ok": True}

    def choose_target(self, card_id: str, sid: str) -> dict:
        """The user's choice of session for a card, checked against the sessions open right now. It replaces
        the automatic one and takes back any approval of the card (and of its chain) for the old one. A
        card that was typed into a session stays with it: its delivery or retry is about that session."""
        with self.lock, self.store.lock:
            card = self.find(card_id)
            if not card or card.state in IN_FLIGHT or card.state == DELIVERED:
                return {"error": "Can't change this card's session."}
            if card.sent_text:
                name = card.target.name if card.target else "its session"
                return {"error": f"This card was typed into {name} before, so it stays with that session — retry "
                                 "it there, or remove it and draft a new card."}
            known = self._known()
            drafts.refresh_choices(card, known)
            target = next((t for t in card.choices if t.sid == sid), None)
            if not target:
                return {"error": "That session can't take this card any more (it closed, or works in another "
                                 "project) — the list shows the sessions that can."}
            card.target, card.target_lost = target, ""
            card.approved = ""
            card.state = NEEDS_INPUT
            drafts.check(card)
            self._unapprove_chain(card)
        self.save()
        return {"ok": True}

    def remove(self, card_id: str) -> dict:
        """Removes a card, and the later steps that need its answer (they could never be sent)."""
        with self.lock:
            card = self.find(card_id)
            if not card or card.state in IN_FLIGHT:
                return {"error": "A card on its way can't be removed."}
            if card.owner:
                return {"error": "This card is a step of an agent: reply to the agent to have it written again, or "
                                 "stop the agent."}
            gone = {card.id}
            for c in self.cards:                         # cards of a chain are kept in step order
                if c.after in gone and c.state not in IN_FLIGHT:
                    gone.add(c.id)
            self.cards = [c for c in self.cards if c.id not in gone]
        self.save()
        return {"ok": True, "removed": len(gone)}

    def remove_chain(self, chain: str) -> dict:
        """Removes a whole chain from the list: every step, sent or not. Only the list changes: what was sent
        stays in its session. Refused while a step is on its way (being typed, or running in the
        background), since what becomes of it is still to be seen."""
        with self.lock:
            cards = self.chain_cards(chain)
            if not cards:
                return {"error": "That chain isn't listed any more."}
            busy = next((c for c in cards if c.state in IN_FLIGHT or c.id in self.runs), None)
            if busy:
                return {"error": f"Step {busy.step} of this chain is on its way — remove the chain once it has "
                                 "arrived, or stop its run first."}
            gone = {c.id for c in cards}
            self.cards = [c for c in self.cards if c.id not in gone]
            for cid in gone:
                self._last_turn.pop(cid, None)
                self._idle_since.pop(cid, None)
        self.save()
        return {"ok": True, "removed": len(gone)}

    def launch_chain(self, steps: list[dict], root: str, source: str) -> dict:
        """Fresh cards from a chain template's steps ([{agent, text, after}], filled in), for the project
        at `root`: unapproved, routed like drafted ones. No provider is asked."""
        with self.store.lock:
            known = self._known()
        project = next((p for p in known if p.root == root), None)
        if not project:
            return {"error": "That project isn't open any more — choose another."}
        rules = drafts.one(self.rules())
        cards: list[Card] = []
        for s in steps:
            card = drafts.new_card(project.name, s.get("text", ""), source=source)
            card.rules = rules
            card.agent = s.get("agent") if s.get("agent") in ("claude", "codex") else ""
            after = s.get("after", -1)
            if isinstance(after, int) and 0 <= after < len(cards):
                prev = cards[after]
                prev.chain = prev.chain or "chain-" + prev.id
                prev.step = prev.step or 1
                card.chain, card.step, card.after = prev.chain, prev.step + 1, prev.id
            drafts.place(card, project)
            cards.append(card)
        with self.lock:
            self.cards = cards + self.cards
        self.save()
        return {"cards": len(cards)}

    # ---- chains: one session's answer feeds the next step
    def chain_cards(self, chain: str) -> list[Card]:
        return sorted((c for c in self.cards if chain and c.chain == chain), key=lambda c: c.step)

    def revision(self, chain: str) -> str:
        return drafts.chain_revision(self.chain_cards(chain))

    def _approve(self, card: Card, **kw) -> tuple[bool, str]:
        return self.dispatcher.approve(card, chain_rev=self.revision(card.chain) if card.chain else "", **kw)

    def _unapprove_chain(self, card: Card):
        """A change to what the chain's approval covers (a step's text, its session) takes it back from
        the steps not sent yet: they need the chain approved again."""
        if not card.chain:
            return
        rev = self.revision(card.chain)
        for c in self.chain_cards(card.chain):
            if c.state not in IN_FLIGHT and c.state != DELIVERED and c.chain_rev != rev:
                c.chain_mode, c.chain_rev = "", ""
                if c.approved:
                    drafts.unapprove(c)

    def approve_chain(self, chain: str, mode: str, revision: str | None = None) -> tuple[bool, str, list[Card]]:
        """Approves a chain's steps and the sessions they go to. mode CHAIN_STEPS: each step's prompt still
        needs its own approval. CHAIN_AUTO: every step is approved now; the first is sent at once and each
        later one as soon as the earlier step has answered. revision: the chain's revision as the page
        showed it; an approval of anything else is refused. Returns the cards to send now (run send() off
        the UI thread)."""
        if mode not in (CHAIN_STEPS, CHAIN_AUTO):
            return False, "Unknown approval.", []
        with self.lock:
            cards = self.chain_cards(chain)
            if not cards:
                return False, "No such chain.", []
            executing = self._executing()
            if executing:
                return False, executing["reason"], []
            pending = [c for c in cards if c.state not in IN_FLIGHT and c.state != DELIVERED]
            if any(not c.target or (c.target_lost and not c.sent_text) for c in pending):
                return False, "Choose a session for every step first.", []
            rev = self.revision(chain)
            if revision is not None and revision != rev:
                return False, "The chain changed since it was shown — check it, then approve again.", []
            for c in pending:
                c.chain_mode, c.chain_rev = mode, rev
            send = []
            if mode == CHAIN_AUTO:
                for c in pending:
                    if c.state == AWAITING and not c.sent_text and self._approve(c)[0]:
                        send.append(c)
        self.save()
        return True, "", send

    def reconcile(self) -> list[Card]:
        """Cards whose delivery was uncertain and whose prompt has now shown up in their session's record
        (once, after the point it was sent at) become delivered. Reads only: nothing is typed."""
        done = []
        with self.lock:
            unsure = [c for c in self.cards if c.state == UNCERTAIN and c.sent_text and c.target]
        for card in unsure:
            index, ambiguous = drafts.find_prompt(card, self.dispatcher.turns(card))
            with self.lock:
                if card.state != UNCERTAIN:
                    continue
                if index is not None:
                    card.set_state(DELIVERED, f"{card.target.name} recorded the prompt (confirmed later).", self.clock())
                    done.append(card)
                elif ambiguous and "more than once" not in card.note:
                    card.set_state(UNCERTAIN, f"The prompt appears more than once in {card.target.name}'s record — "
                                              "check the session; terminALL won't guess which one this card sent.",
                                   self.clock())
        if done:
            self.save()
        return done

    def advance(self) -> list[tuple[Card, bool]]:
        """Attaches each finished step's answer to the step after it. Returns the steps that became ready,
        with True for those approved to go at once (an automatic chain; run send() off the UI thread).
        Called after every refresh, after reconcile() (an earlier step may have been confirmed late)."""
        out = []
        with self.lock:
            waiting = [c for c in self.cards if c.after and not c.input and c.chain_mode and c.state == WAITING]
        for card in waiting:
            prev = self.find(card.after)
            if not prev or prev.state != DELIVERED or not prev.target:
                continue
            answer, note = self._answer(prev)
            with self.lock:
                if card.input or card.state != WAITING:
                    continue
                if answer is None:
                    if note and note != card.note:
                        card.set_state(WAITING, note, self.clock())
                    continue
                drafts.attach(card, answer, prev.target.label)
                card.state = NEEDS_INPUT
                drafts.check(card)
                if card.state != AWAITING:
                    continue
                # a cut answer is never sent unseen: the user approves that step
                auto = card.chain_mode == CHAIN_AUTO and not card.input_cut and self._approve(card)[0]
                if card.chain_mode == CHAIN_AUTO and card.input_cut:
                    card.set_state(AWAITING, f"Step {card.step - 1}'s answer was too long and its start was cut — "
                                             "check it, then approve this step.", self.clock())
                out.append((card, auto))
        if out:
            self.save()
        return out

    def _answer(self, prev: Card) -> tuple[str | None, str]:
        """The session's whole answer to the step it was sent, once its turn is over: (text, "") or
        (None, why it isn't there yet). The answer is the assistant text after the recorded prompt,
        up to the next prompt."""
        if is_background(prev.target):           # a background run's answer came with its end
            self._last_turn[prev.id] = DONE if prev.run_answer else SILENT
            if prev.run_answer:
                return prev.run_answer, ""
            return None, f"Step {prev.step} finished in the background without an answer — nothing to attach."
        outcome, texts = self._turn(prev)
        self._last_turn[prev.id] = outcome
        name, n = prev.target.name, prev.step
        if outcome == DONE:
            return "\n\n".join(t.strip() for t in texts if t.strip()), ""
        return None, {
            CLOSED: f"{name} closed before it answered step {n} — its answer can't be attached.",
            AMBIGUOUS: (f"Step {n}'s prompt appears more than once in {name}'s record, so terminALL can't "
                        "tell which answer belongs to it. Check that session, then remove this step or draft it again."),
            UNSEEN: f"Waiting to find step {n}'s prompt in {name}'s record.",
            INTERRUPTED: (f"Step {n} was interrupted in {name}, so its answer may be partial and isn't "
                          "attached. Remove this step, and draft it again once that session has a complete answer."),
            SILENT: f"{name} hasn't written an answer to step {n} — nothing to attach yet.",
        }.get(outcome, f"Waiting for {name} to finish step {n}.")

    def _turn(self, card: Card) -> tuple[str, list[str]]:
        """How the session's turn after a delivered card's prompt stands, from the session's own record:
        (outcome, the assistant texts after the prompt, up to the next prompt). DONE needs the turn over
        (the session idle for SETTLED seconds), not interrupted, and some text written. A background run's
        turn is over when the run is: its answer came with its end."""
        if is_background(card.target):
            if card.state != DELIVERED:
                return BUSY, []
            return (DONE, [card.run_answer]) if card.run_answer.strip() else (SILENT, [])
        with self.store.lock:
            s = self.store.find_session(card.target.sid)
            if not s or not s.live:
                return CLOSED, []
            tr = s.main
            turns = [list(t) for t in tr.turns] if tr else []
            # "shell": the turn is over, only a background command still runs
            idle, interrupt = s.status in (RAW_IDLE, RAW_SHELL), tr.last_interrupt if tr else 0.0
        start, ambiguous = drafts.find_prompt(card, turns)
        if ambiguous:
            return AMBIGUOUS, []
        if start is None:
            return UNSEEN, []
        texts = []
        for ts, role, text in turns[start + 1:]:
            if role == "user":
                break
            texts.append(text)
        if interrupt >= turns[start][0]:                # both times come from the session's own record
            return INTERRUPTED, texts
        if not idle:
            self._idle_since.pop(card.id, None)
            return BUSY, texts
        first = self._idle_since.setdefault(card.id, self.clock())
        if not any(t.strip() for t in texts):          # not started yet, or a turn that wrote nothing
            return (SILENT if self.clock() - first > QUIET else BUSY), texts
        if self.clock() - first < SETTLED:
            return BUSY, texts
        return DONE, texts

    # ---- chains: under way or finished
    def _chains(self) -> dict[str, list[Card]]:
        """Each chain's cards in step order; chains in the order their cards are listed (newest first)."""
        out: dict[str, list[Card]] = {}
        for c in self.cards:
            if c.chain:
                out.setdefault(c.chain, []).append(c)
        for cards in out.values():
            cards.sort(key=lambda c: c.step)
        return out

    @staticmethod
    def _whole(cards: list[Card]) -> bool:
        """Every step of the chain is still kept: one first step, and every other step after a step of the
        chain, one step further on (two steps can wait for the same answer)."""
        by_id = {c.id: c for c in cards}
        first = [c for c in cards if not c.after]
        return len(first) == 1 and first[0].step == 1 and all(
            not c.after or (c.after in by_id and c.step == by_id[c.after].step + 1) for c in cards)

    @staticmethod
    def _ends(cards: list[Card]) -> list[Card]:
        """A chain's last steps: those no other step waits for (one, unless two steps need the same answer)."""
        waited = {c.after for c in cards}
        return [c for c in cards if c.id not in waited]

    def complete(self) -> list[Card]:
        """Once every step of a chain was delivered, marks each of its last steps finished when its turn is
        over in its session: the same evidence advance() waits for before it hands an answer on. Kept on
        those steps, so a finished chain stays finished after a restart and once the session closes. A
        chain with steps no longer kept is never marked. Reads only; called after advance() on every
        refresh. Returns the cards marked."""
        with self.lock:
            last = [c for cards in self._chains().values()
                    if self._whole(cards) and all(c.state == DELIVERED for c in cards)
                    for c in self._ends(cards) if not c.finished and c.target]
        done = []
        for card in last:
            outcome, _ = self._turn(card)
            with self.lock:
                self._last_turn[card.id] = outcome
                if outcome == DONE and card.state == DELIVERED and not card.finished:
                    card.finished = self.clock()
                    done.append(card)
        if done:
            self.save()
        return done

    def _chain_json(self, chain: str, cards: list[Card]) -> dict:
        """A chain for the page's Ongoing and Completed tabs: completed once the turn of each of its last
        steps was seen over (complete()); anything else is ongoing, with a short reason."""
        n, ends = len(cards), self._ends(cards)
        current = next((c for c in cards if c.state != DELIVERED), None)
        last = next((c for c in ends if not c.finished), ends[-1])         # the last step still to finish
        name = (last.target.label if is_background(last.target) else last.target.name) if last.target else "its session"
        if all(c.finished for c in ends):
            at = time.strftime('%H:%M', time.localtime(max(c.finished for c in ends)))
            status, reason = "completed", f"All {n} steps delivered; the last one finished at {at}."
        elif not self._whole(cards):
            status, reason = "ongoing", "Some of its steps are no longer kept, so terminALL can't confirm that it finished."
        elif current is None:
            status, reason = "ongoing", {
                CLOSED: f"All {n} steps delivered; {name} closed before its last turn was seen finishing.",
                INTERRUPTED: f"All {n} steps delivered; the last one was interrupted in {name}.",
                AMBIGUOUS: f"All {n} steps delivered; the last prompt appears more than once in {name}'s record.",
                SILENT: f"All {n} steps delivered; {name} hasn't written an answer to the last one.",
            }.get(self._last_turn.get(last.id, ""), f"All {n} steps delivered; waiting for {name} to finish the last one.")
        else:
            k = current.step
            approved = bool(current.chain_mode) and current.chain_rev == self.revision(chain)
            if current.state == NEEDS_INPUT:
                what = "needs input"
            elif not approved and not current.sent_text and current.state in (AWAITING, WAITING):
                what = "drafted, approve the chain to start it" if k == 1 else "approve the chain again"
            elif current.state == WAITING:
                what = f"waiting for step {k - 1}'s answer"
            else:
                what = current.state
            status, reason = "ongoing", f"Step {k} of {n}: {what}."
        route = []
        for c in cards:
            who = AGENT_LABEL.get(c.agent or (c.target.agent if c.target else ""), "")
            route.append((c.project or "?") + (f" ({who})" if who else ""))
        first = cards[0]
        return {"id": chain, "title": one_line(first.goal or first.source or "Chain", 120), "route": " → ".join(route),
                "cards": [c.id for c in cards], "steps": n, "status": status, "reason": reason,
                "removable": not any(c.state in IN_FLIGHT or c.id in self.runs for c in cards),
                "step": current.step if current else cards[-1].step}

    # ---- approvals pause while a chain is executing
    def _executing(self) -> dict | None:
        """The chain under way right now, if one is: while it is, no card or chain is approved (approve(),
        approve_ready(), approve_chain()), so nothing else is started in the middle of it. A chain is under
        way while one of its steps is being sent or runs in the background, and while the turn after a
        delivered step is still going, until its answer has been handed to the next step (an automatic
        chain sends that step at once) or its last turn is over. A chain waiting for you (an approval, a
        retry, a closed or interrupted session, a removed step) is not. Lock held."""
        for chain, cards in self._chains().items():
            ends = self._whole(cards) and all(c.state == DELIVERED for c in cards)
            for c in cards:
                if c.state in IN_FLIGHT or c.id in self.runs:
                    busy = c
                elif c.state == DELIVERED and c.target and not c.finished and self._last_turn.get(c.id) not in STOPPED:
                    nxt = [w for w in cards if w.after == c.id]
                    handing_on = any(w.state == WAITING and w.chain_mode and not w.input for w in nxt)
                    if not (handing_on or (ends and not nxt)):
                        continue
                    busy = c
                else:
                    continue
                where = busy.project or (busy.target.name if busy.target else "a project")
                return {"chain": chain, "step": busy.step, "steps": len(cards),
                        "reason": f"Approvals are paused while step {busy.step} of {len(cards)} of the chain for "
                                  f"{where} is running. They come back once it has finished or needs you."}
        return None

    def paused(self) -> dict | None:
        """Why approvals are paused right now (a chain is under way), or None."""
        with self.lock:
            return self._executing()

    # ---- approval and dispatch
    def approve(self, card_id: str, retry: bool = False, shown: tuple[str, str] | None = None) -> tuple[bool, str, Card | None]:
        """Marks one card for sending. shown: (prompt, session id) as the page showed them; a card that
        changed since isn't approved. The caller runs send(card) off the UI thread."""
        with self.lock:
            card = self.find(card_id)
            if not card:
                return False, "No such card.", None
            executing = self._executing()
            if executing:
                return False, executing["reason"], None
            ok, why = self._approve(card, retry=retry, shown=shown)
        if ok:
            self.save()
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
                if self._executing():                # a chain step approved just now: the rest wait for it
                    break
                if self._approve(card, shown=shown.get(card.id) if shown is not None else None)[0]:
                    out.append(card)
        if out:
            self.save()
        return out

    def send(self, card: Card) -> str:
        """Sends an approved card: typed into its session, or given to a new background run."""
        if is_background(card.target):
            return self._start_run(card)
        return self.dispatcher.dispatch(card)

    # ---- background runs: no window; terminALL is where the user sees and answers them
    def _start_run(self, card: Card) -> str:
        t = card.target
        name = AGENT_LABEL.get(t.agent, t.agent)
        with self.lock:
            if card.approved != card.binding():
                card.set_state(BLOCKED, "The prompt changed after approval — approve it again.", self.clock())
                self.save()
                return card.state
            self._release_ended()
            key = folder_key(t.root)
            hold = self.held.get(key)
            if hold:
                busy = self.find(hold.card)
                who = f"{busy.project}, step or card started earlier" if busy else "a card removed since"
                if hold.unverified:
                    why = (f"terminALL couldn't check that the processes a background run in {short_path(t.root)} "
                           f"({who}) started have all ended, so the folder stays reserved while terminALL runs.")
                elif hold.leftover:
                    why = (f"A stopped background run in {short_path(t.root)} ({who}) left processes that are still "
                           "running — approve this one again once they have ended.")
                else:
                    why = (f"Another background run is working in {short_path(t.root)} ({who}) — approve this one "
                           "again when it has finished.")
                card.set_state(BLOCKED, why, self.clock())
                self.save()
                return card.state
            # held from here: a second approval for this folder, at the same moment, is blocked above
            self._attempts += 1
            attempt = self._attempts
            self.held[key] = Hold(card.id, attempt)
            self._stopping.discard(card.id)
            card.sent_text, card.sending_text, card.sent_at = card.prompt(), "", self.clock()
            card.run_session, card.run_answer, card.run_log, card.run_approvals = "", "", [], []
            # a new attempt: the last one's changes make way for this one's (a blocked retry kept them)
            card.run_start, card.run_changes = {"at": self.clock(), "git": None}, {}
            card.set_state(RUNNING, f"Starting {name} in the background in {short_path(t.root)}…", self.clock())
        self.save()                               # saved before it starts: a restart then knows it ran
        before = self._snapshot(t.root)           # how the worktree stands before anything starts (outside the lock)
        with self.lock:
            card.run_start = {"at": card.run_start.get("at", self.clock()), "git": before}
        try:
            run = self.runner.create(t.agent, t.root, lambda event: self._on_run(card, event, attempt))
            with self.lock:
                stopped = card.id in self._stopping       # stopped (or terminALL closing) while it was created
                if not stopped:
                    self.runs[card.id] = run
                    self.held[key].run = run
            if stopped:
                with self.lock:
                    self._stopping.discard(card.id)
                    self._release(key, attempt)
                    card.run_start, card.run_changes = {}, {}        # nothing ran: nothing to show
                    card.set_state(FAILED, "You stopped the background run before it started. Retry it or remove "
                                           "the card.", self.clock())
                self.save()
                return card.state
            run.start(card.sent_text)
        except RunError as e:
            with self.lock:                       # nothing was started: the folder is free again
                if self._held_by(card.id, attempt):
                    self.runs.pop(card.id, None)
                self._release(key, attempt)
                self._stopping.discard(card.id)
                card.run_start, card.run_changes = {}, {}
                card.set_state(FAILED, str(e), self.clock())
            self.save()
        return card.state

    def _held_by(self, card_id: str, attempt: int) -> bool:
        return any(h.card == card_id and h.attempt == attempt for h in self.held.values())

    def _release(self, key: str, attempt: int) -> None:
        """Frees a folder, if this start of a run still holds it. Lock held."""
        hold = self.held.get(key)
        if hold and hold.attempt == attempt:
            del self.held[key]

    def _release_ended(self) -> None:
        """Frees the folders whose stopped runs left processes behind once those have ended (never one whose
        cleanup couldn't be checked: what such a run left is unknown). Lock held."""
        for key, hold in list(self.held.items()):
            if (hold.leftover and hold.run is not None and not hold.run.unverified()
                    and not hold.run.leftover()):
                del self.held[key]
                card = self.find(hold.card)
                if card and card.note.startswith("Cleanup incomplete"):
                    card.note = "The processes the background run left have ended since; its folder is free again."

    def _on_run(self, card: Card, event, attempt: int = 0) -> None:
        """One event of a card's background run (from the run's own thread). attempt: which start of the
        card it belongs to; an event of an earlier start (ended, then retried) changes nothing."""
        name = AGENT_LABEL.get(card.target.agent, card.target.agent) if card.target else "The run"
        save = False
        changes = None
        if isinstance(event, Finished):
            with self.lock:
                if attempt and not self._held_by(card.id, attempt):
                    return
            # its processes have ended and its folder is still held: how the worktree ended is the run's doing
            changes = self._run_changes(card)
        with self.lock:
            now = self.clock()
            if attempt and not self._held_by(card.id, attempt):
                return
            if isinstance(event, Started):
                card.run_session = event.session
                if card.id not in self._stopping:
                    card.set_state(RUNNING, f"{name} is working in the background.", now)
                save = True
            elif isinstance(event, Activity):
                self._log(card, "activity", event.text)
                if card.state == RUNNING and card.id not in self._stopping:
                    card.note = f"{name} is working: {event.text}"
            elif isinstance(event, Message):
                self._log(card, "message", event.text)
            elif isinstance(event, Approval):
                if card.id in self._stopping:
                    return                        # it is being stopped: nobody is asked any more
                card.run_approvals = [a for a in card.run_approvals if a["id"] != event.id] + [
                    {"id": event.id, "kind": event.kind, "title": event.title, "detail": event.detail}]
                self._log(card, "asks", event.title)
                card.set_state(ASKING, f"{name} asks to {event.title} — allow or deny it here.", now)
                self.notices.append(("approval", card))
                save = True
            elif isinstance(event, Resolved):
                card.run_approvals = [a for a in card.run_approvals if a["id"] != event.id]
                if card.state == ASKING and not card.run_approvals:
                    card.set_state(RUNNING, f"{name} is working in the background.", now)
                save = True
            elif isinstance(event, Finished):
                # its processes have ended by now (or are reported as left over): only then is the folder free
                self.runs.pop(card.id, None)
                key = next((k for k, h in self.held.items() if h.card == card.id and h.attempt == attempt), None)
                if key is not None:
                    if event.leftover or event.unverified:
                        self.held[key].leftover = True
                        self.held[key].unverified = event.unverified
                    else:
                        del self.held[key]
                card.run_approvals = []
                if changes is not None:
                    card.run_changes = changes
                stopped = card.id in self._stopping
                self._stopping.discard(card.id)
                folder = short_path(card.target.root) if card.target else "its folder"
                if event.unverified:
                    left = ("Cleanup unverified: terminALL couldn't list the processes it started, so it can't tell "
                            f"whether they all ended; {folder} stays reserved while terminALL runs. ")
                elif event.leftover:
                    left = (f"Cleanup incomplete: {len(event.leftover)} process(es) it started (pid "
                            f"{', '.join(map(str, event.leftover))}) still run after being forced to stop, so "
                            f"{folder} stays reserved until they end. ")
                else:
                    left = ""
                if event.ok:
                    card.run_answer = event.answer
                    card.set_state(DELIVERED, left + f"{name} finished in the background.", now)
                elif stopped:
                    card.set_state(FAILED, left + "You stopped the background run. Check the project, then retry "
                                                  "it or remove the card.", now)
                else:
                    card.set_state(FAILED, left + f"The background run didn't finish: "
                                                  f"{event.error or 'unknown error'}", now)
                self.notices.append(("finished", card))
                save = True
        if save:
            self.save()

    @staticmethod
    def _snapshot(root: str) -> dict | None:
        try:
            return git.snapshot(root)
        except Exception:                         # a summary that can't be taken never stops a run
            return None

    def _run_changes(self, card: Card) -> dict | None:
        """What the worktree shows changed between the start of a card's run and now (its end), and why
        that may include more than the run's own work. None when no start was recorded."""
        if not card.run_start:
            return None
        start = card.run_start.get("git")
        if not start:
            return {"state": "unavailable", "reason": "The project folder isn't a git worktree (or git couldn't "
                                                      "read it when the run started), so its changes can't be shown."}
        try:
            end = git.snapshot(start["top"])
            if not end:
                return {"state": "unavailable", "reason": "git couldn't read the worktree when the run ended."}
            out = git.run_changes(start, end)
        except Exception as e:
            return {"state": "unavailable", "reason": f"git couldn't compare the worktree ({type(e).__name__})."}
        mixed = []
        if start.get("dirty"):
            mixed.append("The worktree already had uncommitted changes when the run started; a file changed "
                         "again may hold edits of both.")
        others = self._others_in(start["top"], card.run_start.get("at", card.sent_at), card.run_session)
        if others:
            mixed.append(f"Other sessions worked in this repository during the run: {', '.join(others)}.")
        out.update(state="complete", mixed=mixed)
        return out

    def _others_in(self, top: str, since: float, own: str) -> list[str]:
        """The sessions (other than the run's own) active in this repository since the run started."""
        key = folder_key(top)
        try:
            with self.store.lock:
                sessions = self.store.all_sessions()
                found = [s.name for s in sessions if s.sid != own and s.cwd and s.last_ts >= since
                         and folder_key(self.store.git_root(s.cwd) or s.cwd) == key]
        except Exception:
            return []
        return sorted(set(found))[:5]

    def _log(self, card: Card, kind: str, text: str):
        card.run_log = (card.run_log + [[self.clock(), kind, text]])[-RUN_LOG:]

    def answer_run(self, card_id: str, approval_id: str, allow: bool) -> dict:
        """The user's decision on what a background run asked to do."""
        with self.lock:
            card = self.find(card_id)
            run = self.runs.get(card_id)
            asked = next((a for a in card.run_approvals if a["id"] == approval_id), None) if card else None
            if not card or not run or not asked:
                return {"error": "That request isn't waiting any more."}
            self._log(card, "allowed" if allow else "denied", asked["title"])
        if not run.answer(approval_id, allow):
            return {"error": "The run no longer waits for that answer."}
        return {"ok": True}

    def stop_run(self, card_id: str) -> dict:
        """Stops a card's background run and returns once its processes have ended (or were forced to):
        until then the card says it is stopping, and its folder stays held."""
        with self.lock:
            run = self.runs.get(card_id)
            starting = any(h.card == card_id and h.run is None for h in self.held.values())
            if not run and not starting:
                return {"error": "This card has no background run."}
            self._stopping.add(card_id)
            card = self.find(card_id)
            if card:
                card.run_approvals = []
                card.note = "Stopping the background run: waiting for its processes to end…"
        if run:
            run.stop()                            # waits: never with the lock held
        return {"ok": True}

    def stop_all(self, wait: float = 10.0):
        """Ends every background run (terminALL is closing: nobody would see their questions), all at
        once, and waits up to `wait` seconds for their processes to have ended."""
        with self.lock:
            runs = list(self.runs.items())
            self._stopping.update(h.card for h in self.held.values() if h.run is None)   # still starting: never will
            self._stopping.update(cid for cid, _ in runs)
        threads = [threading.Thread(target=run.stop, daemon=True) for _, run in runs]
        for t in threads:
            t.start()
        end = time.monotonic() + wait
        for t in threads:
            t.join(max(0.0, end - time.monotonic()))

    def run_sessions(self) -> set[str]:
        """The agents' own session ids of background runs (the window tells about those itself)."""
        with self.lock:
            return {c.run_session for c in self.cards if c.run_session}

    def take_notices(self) -> list[tuple[str, Card]]:
        with self.lock:
            out, self.notices = self.notices, []
        return out

    def busy_with(self, sid: str | None) -> bool:
        """A card is being typed into this session (a hand-typed send must wait)."""
        return bool(sid) and (self.dispatcher.busy_with(sid) or any(
            c.target and c.target.sid == sid and c.state in IN_FLIGHT for c in self.cards))

    # ---- what the page shows
    def summary(self) -> dict:
        """For the window's header: the chains still under way (each at its first step not delivered yet)
        and how many cards wait for an approval."""
        with self.lock:
            chains: dict[str, list[Card]] = {}
            for c in self.cards:
                if c.chain:
                    chains.setdefault(c.chain, []).append(c)
            active = []
            for cards in chains.values():
                cards.sort(key=lambda c: c.step)
                current = next((c for c in cards if c.state != DELIVERED), None)
                if current is None:
                    continue
                agent = current.agent or (current.target.agent if current.target else "")
                active.append({"project": cards[0].project, "step": current.step, "steps": len(cards),
                               "state": current.state, "agent": AGENT_LABEL.get(agent, "")})
            ready = sum(1 for c in self.cards if c.state == AWAITING and not c.sent_text
                        and (not c.chain or (c.chain_mode and c.chain_rev == self.revision(c.chain))))
            runs = [c for c in self.cards if c.id in self.runs]
        return {"chains": active, "ready": ready, "runs": len(runs),
                "asking": sum(1 for c in runs if c.state == ASKING)}

    def view(self) -> dict:
        with self.lock, self.store.lock:
            self._release_ended()
            known = self._known()
            for card in self.cards:
                if card.state not in IN_FLIGHT and card.state != DELIVERED:
                    if not card.root and not card.projects:       # restored after a restart: route it again
                        drafts.route(card, known)
                    drafts.refresh_choices(card, known)
            cards = [self._card_json(c) for c in self.cards]
            chains = [self._chain_json(chain, steps) for chain, steps in self._chains().items()]
            paused = self._executing()
        return {"cards": cards, "chains": chains, "drafting": self.drafting, "drafted": dict(self.drafted),
                "paused": paused,
                "maxRequest": MAX_REQUEST,
                "requests": [{"ts": r["ts"], "time": time.strftime("%H:%M", time.localtime(r["ts"])), "text": r["text"],
                              "questions": r["questions"], "error": r["error"]} for r in self.requests[-8:]],
                "ready": sum(1 for c in self.cards if c.state == AWAITING and not c.sent_text and (not c.chain or c.chain_mode))}

    @staticmethod
    def _target_json(c: Card, t) -> dict:
        """A session to show in a card's selector, with what tells two alike apart (window, folder)."""
        nearby = bool(c.root) and t.root != c.root               # a session working in a folder above
        return {"sid": t.sid, "name": t.name, "provider": AGENT_LABEL.get(t.agent, t.agent), "tty": t.tty,
                "folder": short_path(t.root), "linked": t.linked,
                "label": t.label + (f" · {short_path(t.root)}" if nearby else "")}

    @staticmethod
    def _session_hint(c: Card) -> str:
        """What the user needs to do when no session can take the card ("" when one can)."""
        if c.choices:
            return ""
        if not c.root:
            return "Choose the project first."
        return f"Open a {AGENT_LABEL.get(c.agent, 'Claude Code or Codex')} session in {c.project}."

    def _card_json(self, c: Card) -> dict:
        t = c.target
        progress = None
        background = is_background(t)
        if background and c.sent_text:
            messages = [x for x in c.run_log if x[1] == "message"]
            doing = next((x[2] for x in reversed(c.run_log) if x[1] == "activity"), "")
            progress = {"status": c.state, "doing": one_line(doing, 120), "replies": len(messages),
                        "last": one_line(messages[-1][2], 200) if messages else ""}
        elif t and c.state in (DELIVERED, UNCERTAIN) + IN_FLIGHT:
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
            "target": dict(self._target_json(c, t), available=not c.target_lost, lost=c.target_lost) if t else None,
            "choices": [self._target_json(c, x) for x in c.choices],
            "retargetable": c.state not in IN_FLIGHT and c.state != DELIVERED and not c.sent_text,
            "sessionHint": self._session_hint(c),
            "projects": [{"root": p.root, "label": f"{p.name} — {short_path(p.root)}"} for p in c.projects],
            "state": c.state, "note": c.note, "prompt": c.prompt(),
            "sent": c.sent_text,
            "agent": AGENT_LABEL.get(c.agent, ""),
            "chain": c.chain, "step": c.step, "steps": len(self.chain_cards(c.chain)) if c.chain else 0,
            "chainMode": c.chain_mode if c.chain_mode and c.chain_rev == self.revision(c.chain) else "",
            "chainRevision": self.revision(c.chain) if c.chain else "",
            "input": c.input, "inputFrom": c.input_from, "inputCut": c.input_cut,
            "approvable": not c.sent_text and c.state in (AWAITING, BLOCKED, FAILED)
                          and (not c.chain or (bool(c.chain_mode) and c.chain_rev == self.revision(c.chain))),
            "retry": bool(c.sent_text) and c.state in (AWAITING, BLOCKED, FAILED, UNCERTAIN),
            "editable": c.state not in IN_FLIGHT and c.state != DELIVERED,
            # a card on its own can be taken off the list once it is no longer on its way, sent ones too (a
            # chain's steps go with their chain: Remove chain)
            "removable": not c.chain and not c.owner and c.state not in IN_FLIGHT and c.id not in self.runs,
            "owner": c.owner, "round": c.round, "slot": c.slot,
            "progress": progress,
            "background": background,
            "running": c.id in self.runs,
            "stopping": c.id in self.runs and c.id in self._stopping,
            "cleanupIncomplete": any(h.card == c.id and h.leftover for h in self.held.values()),
            "cleanupUnverified": any(h.card == c.id and h.unverified for h in self.held.values()),
            "approvals": list(c.run_approvals) if c.id in self.runs else [],
            "runLog": [{"time": time.strftime("%H:%M:%S", time.localtime(ts)), "kind": kind, "text": text}
                       for ts, kind, text in c.run_log[-12:]],
            "answer": c.run_answer,
            "runChanges": c.run_changes or None,
            "log": [{"time": time.strftime("%H:%M:%S", time.localtime(ts)), "state": st, "note": note}
                    for ts, st, note in c.log[-8:]],
        }
