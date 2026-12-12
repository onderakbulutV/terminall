"""Runs the agents (missions.py): asks the supervisor what to do next, turns its decision into a task card,
reads the worker's answer as a report, and asks again, until the goal is reached, the supervisor asks
you something, or something stops it. No UI code: the bridge calls tick() after every refresh, runs
think() off the UI thread, and sends the cards tick() returns, as it does for an automatic chain.

Every step is a task card owned by the agent, so sending it has the same checks as any card. Nothing
here types into a terminal: AgentChat.send() does, and only for a card that was approved."""
from __future__ import annotations

import itertools
import json
import re
import time
from typing import Callable

from . import drafts
from .types import CUSTOM, READ_ONLY_RULE, AgentType, AgentTypes, builtin
from .chat import (AMBIGUOUS, CLOSED, DONE as TURN_DONE, INTERRUPTED, SILENT, UNSEEN, AgentChat)
from .drafts import (ASKING, AWAITING, BLOCKED, DELIVERED, FAILED as CARD_FAILED, IN_FLIGHT, NEEDS_INPUT, RUNNING,
                     UNCERTAIN, WAITING, Card, is_background)
from . import safety
from .missions import (APPROVAL, ACTIVE, DONE, FAILED, MODES, NEEDS_YOU, ON_ITS_OWN, OVER, PLANNING, STEP, STOPPED,
                       Mission, new_mission)
from .protocol import (AGENT_DRAFT_SCHEMA, AGENT_DRAFT_SYSTEM, ASK, BRIEF, DECISION, DECISION_SCHEMA, FAIL,
                       MAX_DESCRIPTION, NOTE, REPORT, SEND, SUPERVISOR, SUPERVISOR_SYSTEM, TERMINALL, WORKER, YOU,
                       envelope, parse_report, supervisor_input, validate_agent_draft, validate_decision)
from .providers import ProviderError, language_line

MAX_REPLY = 2000
PHASES = ("Plan", "Review", "Build and test", "Delivered")
NO_SUPERVISOR = ("An agent needs an AI supervisor. In Settings › Agent, choose Claude Code or Codex with your plan, "
                 "or Claude with your Anthropic API key (the built-in splitter can't supervise).")


def system_for(supervisor, agent_type: AgentType | None = None, instructions: str = "") -> str:
    """The supervisor's instructions: how agents work in terminALL, the agent's own instructions (its "You are
    …"), how its type's sub-agents work (always, whatever the instructions say), the draft language, and the
    developer's standing instructions."""
    t = agent_type or builtin(CUSTOM)
    text = SUPERVISOR_SYSTEM
    own_prompt = (instructions or "").strip() or t.instructions
    if own_prompt:
        text += "\n\nThis agent's instructions, written by the developer:\n" + own_prompt
    if t.mechanics():
        text += "\n\n" + t.mechanics()
    text += f"\n{language_line(getattr(supervisor, 'language', 'English'))}"
    own = (getattr(supervisor, "instructions", "") or "").strip()
    if own:
        text += ("\n\nThe developer's standing instructions. Follow them when you write each task, unless the "
                 f"agent's definition says otherwise:\n{own}")
    return text


# What an agent's log says about auto mode (the page shows these lines, as they are about what you allowed)
AUTO_ON = ("Auto mode on: the agent approves its steps itself and allows what its background runs ask, without "
           "asking you.")
AUTO_OFF = "Auto mode off: every step waits for your approval again."
AUTO_ALLOWED = "Auto mode allowed:"
AUTO_HELD = "Auto mode left this for you:"

class Agents:
    def __init__(self, chat: AgentChat, supervisor_factory: Callable[[], object | None],
                 clock: Callable[[], float] | None = None, types: AgentTypes | None = None):
        """supervisor_factory: who supervises (asked again for every round, so a changed setting applies at
        once); None when the chosen provider can't (the built-in splitter)."""
        self.chat = chat
        self.factory = supervisor_factory
        self.types = types or AgentTypes(None)     # the agent types a new agent can be (built-in and yours)
        self.clock = clock or chat.clock
        self.thinking: dict[str, int] = {}       # agent id -> the supervisor call in flight for it
        self._tokens = itertools.count(1)
        self.held: dict[tuple[str, str], str] = {}  # (card, request) auto mode left for you -> why
        self.notices: list[tuple[str, Mission]] = []   # (state, agent) for the window to tell
        self.described: dict[str, dict] = {}     # request id -> how filling in a form from a description ended

    @property
    def missions(self) -> list[Mission]:
        return self.chat.missions

    def find(self, mid: str) -> Mission | None:
        return next((m for m in self.missions if m.id == mid), None)

    def _set(self, m: Mission, state: str, note: str = ""):
        """Changes an agent's state; one that now needs you, or ended, is told once. Chat lock held."""
        changed = m.state != state
        m.set(state, note)
        if changed and state in (APPROVAL, NEEDS_YOU, DONE, FAILED):
            self.notices.append((state, m))
        if changed and state in OVER:
            m.finished = self.clock()

    def take_notices(self) -> list[tuple[str, Mission]]:
        with self.chat.lock:
            out, self.notices = self.notices, []
        return out

    # ---- creating and steering
    def describe(self, text: str, rid: str) -> dict:
        """Fills in the Create an agent form from your own description (blocking: off the UI thread). Sends
        only the description and the names of the open projects. How it ended is kept under `rid`, for the page
        to match with the description it sent: {done, ok, form, questions, error}. Nothing is created here."""
        text = "\n".join(line.rstrip() for line in (text or "").splitlines()).strip()[:MAX_DESCRIPTION]
        result: dict = {"done": True, "ok": False, "form": None, "questions": [], "error": "Filling in the form stopped "
                                                                                          "unexpectedly — try again."}
        try:
            if not text:
                result["error"] = "Describe the agent first."
                return result
            supervisor = self.factory()
            if supervisor is None:
                result["error"] = NO_SUPERVISOR
                return result
            with self.chat.store.lock:
                known = self.chat._known()
            names = sorted({p.name for p in known})
            system = f"{AGENT_DRAFT_SYSTEM}\n{language_line(getattr(supervisor, 'language', 'English'))}"
            listing = json.dumps(names, ensure_ascii=False)
            try:
                data = supervisor.ask(system, f"Open projects: {listing}\n\nDescription:\n{text}", AGENT_DRAFT_SCHEMA)
            except ProviderError as e:
                result["error"] = str(e)
                return result
            fields, questions = validate_agent_draft(data, names)
            if fields is None:
                result["error"] = questions[0]
                return result
            roots = {}
            for p in known:                       # a name two open folders share is left for you to tick
                roots.setdefault(p.name, []).append(p.root)
            fields["projects"] = [roots[n][0] for n in fields["projects"] if len(roots.get(n, [])) == 1]
            result.update(ok=True, form=fields, questions=questions, error="")
            return result
        except Exception as e:                      # only its type: nothing of the description is kept
            result["error"] = f"Filling in the form failed unexpectedly ({type(e).__name__}) — try again."
            return result
        finally:
            with self.chat.lock:
                self.described[rid] = result
                for old in list(self.described)[:-8]:
                    del self.described[old]

    def create(self, data) -> dict:
        if self.factory() is None:
            return {"error": NO_SUPERVISOR}
        with self.chat.store.lock:
            known = {p.root: p.name for p in self.chat._known()}
        data = data if isinstance(data, dict) else {}
        kind = self.types.find(data.get("kind") if isinstance(data.get("kind"), str) else CUSTOM)
        if kind is None:
            return {"error": "That agent type no longer exists — choose another."}
        m, problem = new_mission(data, known, self.clock(), kind)
        if not m:
            return {"error": problem}
        with self.chat.lock:
            m.add(envelope(NOTE, TERMINALL, SUPERVISOR, 0, {"text": "Agent created. Plan the first step."}, self.clock()))
            self.missions.insert(0, m)
        self.chat.save()
        return {"ok": True, "id": m.id}

    def reply(self, mid: str, text: str) -> dict:
        """Your answer or guidance, read by the supervisor in its next round. Also how an agent continues after
        it needs you (an empty reply only asks again), how a step waiting for your approval is rewritten
        instead, and how a finished agent is given more to do. Reaching the round limit, a reply allows
        another `rounds` rounds."""
        text = " ".join((text or "").split())[:MAX_REPLY] if isinstance(text, str) else ""
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            card = self.chat.find(m.card) if m.card else None
            if m.state == PLANNING:
                return {"error": "The supervisor is already working on the next step — wait for it."}
            if card and m.reported != card.id and (card.state in IN_FLIGHT or card.state == DELIVERED
                                                  and m.state == STEP):
                return {"error": "Its current step is still under way — wait until the worker has answered, or stop "
                                 "the agent."}
            if card and m.reported != card.id:
                if card.sent_text and card.state != DELIVERED:
                    # it was typed (or may have been): the supervisor is told, the card stays for you to check
                    m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {
                        "text": f"Round {m.round}'s task didn't get an answer (it was {card.state}). Treat it as not done."},
                        self.clock()))
                elif card.state == DELIVERED:
                    m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {
                        "text": f"Round {m.round}'s worker gave no usable answer ({m.note}). Treat it as not done."},
                        self.clock()))
                else:                                # never typed: the supervisor writes the step again
                    self.chat.cards = [c for c in self.chat.cards if c.id != card.id]
                    m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {
                        "text": f"Round {m.round}'s task was not sent. Write the next step again, taking the "
                                "developer's reply into account."}, self.clock()))
                m.reported = card.id
            self._release_closed_slots(m)
            if text:
                m.add(envelope(NOTE, YOU, SUPERVISOR, m.round, {"text": text}, self.clock()))
            if m.round >= m.limit:
                m.limit = m.round + m.rounds
            m.finished = 0.0
            m.paused = False
            self._set(m, PLANNING, "Planning the next step…")
        self.chat.save()
        return {"ok": True}

    def pause(self, mid: str, paused: bool) -> dict:
        """A paused agent starts no new step and asks its supervisor nothing; its current step goes on."""
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            if m.state in OVER:
                return {"error": "This agent has ended."}
            m.paused = bool(paused)
            if not paused and m.note.startswith("terminALL restarted"):
                m.note = ""
        self.chat.save()
        return {"ok": True}

    def set_mode(self, mid: str, mode: str) -> dict:
        """Auto mode on or off, at any time. On (ON_ITS_OWN), the agent approves each step itself, within its
        limits, and allows what its background runs ask, as Claude Code's auto mode does; off, every step waits
        for your approval again. A step waiting now goes on the next refresh. The log says when it changed."""
        if mode not in MODES:
            return {"error": "Unknown mode."}
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            if m.state in OVER:
                return {"error": "This agent has ended."}
            if m.mode != mode:
                m.mode = mode
                m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {"text": AUTO_ON if mode == ON_ITS_OWN else AUTO_OFF},
                               self.clock()))
        self.chat.save()
        return {"ok": True}

    def stop(self, mid: str) -> dict:
        """Ends the agent. A step not sent yet is taken off; a background run is stopped; a step already typed
        into a session goes on there (it can't be taken back), and the agent says so."""
        stop_run = ""
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            if m.state in OVER:
                return {"error": "This agent has ended already."}
            self.thinking.pop(mid, None)            # a supervisor answer arriving later changes nothing
            card = self.chat.find(m.card) if m.card else None
            note = "You stopped the agent."
            if card and m.reported != card.id:
                if card.id in self.chat.runs:
                    stop_run = card.id
                    note += " Its background run is being stopped."
                elif card.sent_text and card.state in IN_FLIGHT + (DELIVERED,):
                    where = card.target.name if card.target else "its session"
                    note += f" Round {m.round}'s task was typed into {where} already and goes on there."
                elif not card.sent_text and card.state not in IN_FLIGHT:
                    self.chat.cards = [c for c in self.chat.cards if c.id != card.id]
                    m.card = ""
                if card.id == m.card:
                    m.reported = card.id
            m.paused = False
            self._set(m, STOPPED, note)
        if stop_run:
            self.chat.stop_run(stop_run)
        self.chat.save()
        return {"ok": True}

    def remove(self, mid: str) -> dict:
        """Takes an agent and its steps off the list, once none of its steps is on its way."""
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            owned = [c for c in self.chat.cards if c.owner == mid]
            if mid in self.thinking or any(c.state in IN_FLIGHT or c.id in self.chat.runs for c in owned):
                return {"error": "A step of this agent is on its way — stop the agent first, then remove it."}
            self.chat.cards = [c for c in self.chat.cards if c.owner != mid]
            self.chat.missions[:] = [x for x in self.missions if x.id != mid]
        self.chat.save()
        return {"ok": True, "removed": len(owned)}

    # ---- every refresh
    def tick(self) -> tuple[list[tuple[str, int]], list[Card]]:
        """Moves every agent on: the supervisor calls to start (run think() for each, off the UI thread) and
        the approved steps to send (run AgentChat.send() for each). Reads sessions' records; types nothing."""
        think, send, allow = [], [], []
        with self.chat.lock:
            paused_chat = self.chat._executing()
            for m in list(self.missions):
                if m.paused or m.state in OVER:
                    continue
                allow += self._auto_answers(m)
                if m.state == PLANNING:
                    if m.id not in self.thinking:
                        token = next(self._tokens)
                        self.thinking[m.id] = token
                        think.append((m.id, token))
                    continue
                card = self.chat.find(m.card) if m.card else None
                if not m.card or m.reported == m.card:
                    continue                          # waiting for you (a question, the round limit, an error)
                if not card:
                    m.reported = m.card
                    self._set(m, NEEDS_YOU, f"Round {m.round}'s step was removed. Reply to tell the agent what to do next.")
                    continue
                if self._follow(m, card, paused_chat):
                    send.append(card)
                if m.state == PLANNING and m.id not in self.thinking:     # a report just read: plan at once
                    token = next(self._tokens)
                    self.thinking[m.id] = token
                    think.append((m.id, token))
        allowed = self._allow(allow)
        if send or think or allowed:
            self.chat.save()
        return think, send

    def _auto_answers(self, m: Mission) -> list[tuple[Mission, str, str, str]]:
        """What the background run of an agent in auto mode asks, to allow: (agent, card, request, what). A
        request the safety check stops is left for you instead, once written in the agent's log. Chat lock held."""
        card = self.chat.find(m.card) if m.mode == ON_ITS_OWN and m.card and m.reported != m.card else None
        if not card or card.state != ASKING or card.id not in self.chat.runs:
            return []
        allow = []
        for a in card.run_approvals:
            why = safety.check(a.get("kind", ""), a["title"], a.get("detail", ""), card.root)
            if not why:
                allow.append((m, card.id, a["id"], a["title"]))
            elif (card.id, a["id"]) not in self.held:
                self.held[(card.id, a["id"])] = why
                m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round,
                               {"text": f"{AUTO_HELD} {a['title']} — {why}. Allow or deny it yourself."}, self.clock()))
        return allow

    def _held(self, m: Mission, card: Card | None) -> list[dict]:
        """The requests of the agent's current step that auto mode left for you: [{id, why}]. Chat lock held."""
        if not card or m.mode != ON_ITS_OWN:
            return []
        return [{"id": a["id"], "why": self.held[(card.id, a["id"])]} for a in card.run_approvals
                if (card.id, a["id"]) in self.held]

    def _allow(self, asked: list[tuple[Mission, str, str, str]]) -> int:
        """Allows each request as you would with Allow (outside the chat lock, as the run is answered), and
        writes each one in the agent's log. Returns how many were allowed."""
        done = 0
        for m, card_id, approval_id, what in asked:
            if self.chat.answer_run(card_id, approval_id, True).get("ok"):
                done += 1
                with self.chat.lock:
                    m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round,
                                   {"text": f"{AUTO_ALLOWED} {what}."}, self.clock()))
        return done

    def _follow(self, m: Mission, card: Card, paused_chat) -> bool:
        """Brings the agent's state in line with its current step. True when the step was approved here (an
        agent that runs on its own) and is to be sent now. Chat lock held."""
        n, worker = m.round, self._worker(card)
        if card.state == DELIVERED:
            if card.slot and card.target and card.slot not in m.slots:      # the slot keeps this session from now on
                m.slots[card.slot] = {"sid": card.target.sid, "name": worker, "root": card.root}
            outcome, texts = self.chat._turn(card)
            if outcome == TURN_DONE:
                self._note_edits(m, card)
                answer = "\n\n".join(t.strip() for t in texts if t.strip())
                report = parse_report(answer)
                slot = m.type().sub(card.slot)
                if slot and slot.keeps_plan:         # its answer is the plan: kept whole for later steps
                    flat = drafts.clean_command(answer)
                    m.plan, m.plan_round = flat[-drafts.MAX_INPUT:], n
                    m.plan_cut = max(0, len(flat) - drafts.MAX_INPUT)
                m.add(envelope(REPORT, WORKER, SUPERVISOR, n, dict(report, worker=worker, project=card.project,
                                                                   slot=card.slot), self.clock()))
                m.reported = card.id
                self._set(m, PLANNING, f"Reading round {n}'s report…")
                return False
            why = {
                CLOSED: f"{worker} closed before it answered round {n}.",
                INTERRUPTED: f"Round {n} was interrupted in {worker}, so its answer may be partial.",
                AMBIGUOUS: f"Round {n}'s prompt appears more than once in {worker}'s record, so its answer can't be told apart.",
                SILENT: f"{worker} finished round {n} without writing an answer.",
                UNSEEN: f"Round {n}'s prompt can't be found in {worker}'s record any more.",
            }.get(outcome)
            if why:
                self._set(m, NEEDS_YOU, why + " Check that session, then reply to tell the agent how to go on.")
            else:
                self._set(m, STEP, f"Round {n}: {worker} is working on it.")
            return False
        if card.state in IN_FLIGHT:
            what = {RUNNING: "running in the background", ASKING: "waiting for your answer on the step below"}
            self._set(m, STEP, f"Round {n}: {what.get(card.state, card.state)}.")
            return False
        if card.state in (BLOCKED, CARD_FAILED, UNCERTAIN) or card.sent_text:
            self._set(m, NEEDS_YOU, f"Round {n} didn't go through ({card.state}): {card.note} Retry the step below, "
                                    "or reply to tell the agent what to do instead.")
            return False
        if card.state in (NEEDS_INPUT, WAITING):
            self._set(m, APPROVAL, f"Round {n} needs you: {card.note or 'choose its session'}")
            return False
        if card.state == AWAITING:
            # while the plan is cut to fit, no step is sent unseen: the supervisor wrote it from part of the plan
            if (m.mode == ON_ITS_OWN and not paused_chat and not card.input_cut and not m.plan_cut and card.chain_mode == ""
                    and self.chat._approve(card)[0]):
                self._set(m, STEP, f"Round {n}: sending to {worker}…")
                return True
            self._set(m, APPROVAL, f"Round {n} is ready: check the step below, then approve it, edit it, or reply to "
                                   "have it written again.")
        return False

    def _slot_problem(self, m: Mission, task: dict) -> str:
        """Why a task can't go to its slot ("" when it can): a slot bound to a session works in that session's
        project only. Chat lock held."""
        bound = m.slots.get(task.get("slot", ""))
        if bound and bound.get("root") and m.root_of(task["project"]) != bound["root"]:
            return (f"The supervisor gave {task['slot']} a task in {task['project']}, but {task['slot']} works in "
                    f"{bound['name']}, in another project.")
        return ""

    def _release_closed_slots(self, m: Mission):
        """A slot whose session has closed lets another session take over (only when you reply). Chat lock held."""
        with self.chat.store.lock:
            open_ids = {t.sid for p in self.chat._known() for t in p.sessions + p.background}
        for k in [k for k, b in m.slots.items() if b["sid"] not in open_ids]:
            name = m.slots.pop(k)["name"]
            m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {
                "text": f"{k}'s session ({name}) has closed; its next step goes to another session, which doesn't "
                        "remember the earlier steps."}, self.clock()))

    def _note_edits(self, m: Mission, card: Card):
        """When you edited the step or chose another session before it was sent, the supervisor is told what
        was sent, so it reasons about that and not about its own draft. Chat lock held."""
        brief = next((x["body"] for x in reversed(m.messages) if x["type"] == BRIEF and x["body"].get("card") == card.id), None)
        if brief is None:
            return
        sent = {"project": card.project, "worker": self._worker(card), "goal": card.goal, "changes": card.changes,
                "constraints": card.constraints, "acceptance": card.acceptance}
        if any(brief.get(k) != v for k, v in sent.items()):
            m.add(envelope(NOTE, YOU, SUPERVISOR, m.round, {
                "text": f"I changed round {m.round}'s task before it was sent. This is what the worker got.", "sent": sent},
                self.clock()))

    @staticmethod
    def _worker(card: Card) -> str:
        t = card.target
        if not t:
            return "its worker"
        return t.label if is_background(t) else t.name

    # ---- one round of the supervisor (blocking: off the UI thread)
    def think(self, mid: str, token: int) -> str:
        """Asks the supervisor for the next decision and applies it, if the agent still waits for this call.
        Returns the agent's state afterwards ("" when the answer was for an earlier call)."""
        with self.chat.lock:
            m = self.find(mid)
            if not m or self.thinking.get(mid) != token or m.state != PLANNING:
                return ""
            definition, messages, plan, kind, prompt = m.definition(), list(m.messages), m.plan, m.type(), m.instructions
            projects, agents, criteria = m.project_names(), list(m.agents), list(m.criteria)
            slots = {sl.id: sl.worker for sl in kind.sub_agents}
        supervisor = self.factory()
        label = getattr(supervisor, "label", "")
        try:
            if supervisor is None:
                raise ProviderError(NO_SUPERVISOR)
            data = supervisor.ask(system_for(supervisor, kind, prompt), supervisor_input(definition, messages, plan=plan),
                                  DECISION_SCHEMA)
            decision, problem = validate_decision(data, projects, agents, criteria, slots)
        except ProviderError as e:
            decision, problem = None, str(e)
        except Exception as e:                          # only its type: the agent's log is saved
            decision, problem = None, f"The supervisor failed unexpectedly ({type(e).__name__})."
        with self.chat.lock:
            if self.thinking.get(mid) != token:
                return ""
            del self.thinking[mid]
            m = self.find(mid)
            if not m or m.state != PLANNING:
                return ""
            m.supervisor = label or m.supervisor
            if decision is not None and decision["task"]:
                problem = self._slot_problem(m, decision["task"])
                decision = None if problem else decision
            if decision is None:
                m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, {"text": f"Your last answer was refused: {problem}"},
                               self.clock()))
                self._set(m, NEEDS_YOU, f"{problem} Reply to try again (you can add guidance), or stop the agent.")
            else:
                m.add(envelope(DECISION, SUPERVISOR, TERMINALL, m.round, decision, self.clock()))
                self._apply(m, decision)
            state = m.state
        self.chat.save()
        return state

    def _apply(self, m: Mission, d: dict):
        """Carries out a valid decision. Chat lock held."""
        if d["action"] == SEND:
            if m.round >= m.limit:
                self._set(m, NEEDS_YOU, f"The agent has used its {m.limit} rounds. Reply to give it {m.rounds} more, "
                                        "or stop it.")
                return
            m.round += 1
            card = self._step(m, d["task"])
            m.card = card.id
            m.add(envelope(BRIEF, SUPERVISOR, WORKER, m.round, {
                "card": card.id, "project": card.project, "agent": d["task"]["agent"] or "any", "slot": card.slot,
                "worker": self._worker(card), "goal": card.goal, "changes": card.changes,
                "constraints": card.constraints, "acceptance": card.acceptance}, self.clock()))
            if m.mode == ON_ITS_OWN:              # approved on the next refresh: nothing to tell you about
                self._set(m, STEP, f"Round {m.round}: about to be sent.")
            else:
                self._set(m, APPROVAL, f"Round {m.round} is ready.")
        elif d["action"] == ASK:
            self._set(m, NEEDS_YOU, f"The agent asks: {d['question']}")
        elif d["action"] == FAIL:
            self._set(m, FAILED, d["summary"] or d["assessment"] or "The supervisor gave up on the goal.")
        else:
            self._set(m, DONE, d["summary"] or d["assessment"] or "The goal is reached.")

    def _step(self, m: Mission, task: dict) -> Card:
        """A task card for the step, routed to the project's session (or a background run) like a drafted card,
        and owned by the agent. Chat lock held."""
        card = drafts.new_card(task["project"], task["goal"], task["changes"], task["constraints"], task["acceptance"],
                               source=f"{m.name} · round {m.round}")
        card.rules = drafts.one(self.chat.rules())
        card.agent = task["agent"]
        card.owner, card.round = m.id, m.round
        slot = m.type().sub(task.get("slot", ""))
        bound = m.slots.get(slot.id) if slot else None
        if slot:
            card.slot = slot.id
            if bound:                                 # the slot keeps its session
                card.only = [bound["sid"]]
            else:                                     # and never takes another slot's
                card.avoid = [b["sid"] for k, b in m.slots.items() if k != slot.id]
            added = [f"Your part, as {slot.label}: {slot.instructions}"] if slot.instructions else []
            if slot.read_only:
                added.append(READ_ONLY_RULE)
            elif m.branch:
                added.append(f"Work on the branch {m.branch}: switch to it, creating it from the current branch if it "
                             "doesn't exist yet, and create no other branch.")
            card.constraints = card.constraints[:drafts.MAX_ITEMS - len(added)] + [drafts.one(x) for x in added]
            if slot.keeps_plan and m.plan:            # its own plan, to revise: a background run starts fresh. No
                drafts.attach(card, m.plan, f"your plan from round {m.plan_round}")   # other sub-agent gets it:
                card.input_cut = m.plan_cut           # the supervisor writes their part of it in its own words
        root = m.root_of(task["project"])
        with self.chat.store.lock:
            known = self.chat._known()
        project = next((p for p in known if p.root == root), None)
        if project:
            drafts.place(card, project)
            if bound and card.target is None:
                card.set_state(NEEDS_INPUT, f"{slot.label}'s session ({bound['name']}) isn't open any more. Open it "
                                            "again, or reply to the agent to let another session take over.",
                               self.clock())
            elif slot and card.target is None and not bound and not card.choices:
                card.set_state(NEEDS_INPUT, f"No {drafts.AGENT_LABEL.get(slot.worker, slot.worker)} session is free for "
                                            f"{slot.label} in {project.name}: open another one, or reply to the agent "
                                            "to do without it.", self.clock())
        else:
            card.root = ""
            card.set_state(NEEDS_INPUT, f"{task['project']} isn't open any more — open a session there, or reply to "
                                        "the agent.", self.clock())
        self.chat.cards.insert(0, card)
        return card

    # ---- what the page shows
    def view(self) -> list[dict]:
        with self.chat.lock:
            out = []
            for m in self.missions:
                card = self.chat.find(m.card) if m.card and m.reported != m.card else None
                out.append({
                    "id": m.id, "name": m.name, "role": m.role, "goal": m.goal, "criteria": m.criteria,
                    "constraints": m.constraints, "projects": [p["name"] for p in m.projects],
                    "agents": m.agents, "mode": m.mode, "rounds": m.rounds, "limit": m.limit, "round": m.round,
                    "state": m.state, "note": m.note, "paused": m.paused, "thinking": m.id in self.thinking,
                    "supervisor": m.supervisor, "card": card.id if card else "", "held": self._held(m, card),
                    "created": time.strftime("%d %b %H:%M", time.localtime(m.created)) if m.created else "",
                    "over": m.state in OVER, "active": m.state in ACTIVE,
                    "canReply": m.state != PLANNING and not (card and (card.state in IN_FLIGHT or (
                        card.state == DELIVERED and m.state == STEP))),
                    "removable": m.id not in self.thinking and not any(
                        c.owner == m.id and (c.state in IN_FLIGHT or c.id in self.chat.runs) for c in self.chat.cards),
                    "criteriaMet": self._criteria(m),
                    "kind": m.kind, "kindLabel": m.type().name, "branch": m.branch,
                    "instructions": m.instructions or m.type().instructions,
                    "slots": [{"id": sl.id, "label": sl.label, "worker": sl.worker, "readOnly": sl.read_only,
                               "keepsPlan": sl.keeps_plan, "session": (m.slots.get(sl.id) or {}).get("name", "")}
                              for sl in m.type().sub_agents],
                    "plan": {"round": m.plan_round, "chars": len(m.plan), "cut": m.plan_cut} if m.plan else None,
                    "phases": list(PHASES) if m.type().plan_keeper() else [],
                    "phase": self.phase(m) if m.type().plan_keeper() else -1,
                    "messages": [self._message_json(x) for x in m.messages[-60:]],
                })
        return out

    @staticmethod
    def phase(m: Mission) -> int:
        """Where an agent whose type keeps a plan stands, as an index into PHASES, from which sub-agents its steps
        went to: planning until the plan's sub-agent has answered, reviewing until another sub-agent gets a step,
        building and testing from then on, delivered once done."""
        keeper = m.type().plan_keeper()
        if m.state == DONE:
            return 3
        if not keeper:
            return -1
        slots = [x["body"].get("slot", "") for x in m.messages if x["type"] in (BRIEF, REPORT)]
        if any(sl and sl != keeper.id for sl in slots):
            return 2
        return 1 if any(x["type"] == REPORT and x["body"].get("slot") == keeper.id for x in m.messages) else 0

    def plan_text(self, mid: str) -> dict:
        """The planner's latest plan, in full as kept, for the page to show when asked."""
        with self.chat.lock:
            m = self.find(mid)
            if not m:
                return {"error": "No such agent."}
            if not m.plan:
                return {"error": "There is no plan yet."}
            return {"text": m.plan, "round": m.plan_round, "cut": m.plan_cut}

    @staticmethod
    def _criteria(m: Mission) -> list[dict]:
        """The supervisor's latest word on each success criterion."""
        last = next((x["body"] for x in reversed(m.messages) if x["type"] == DECISION and x["body"].get("criteria")), None)
        return list(last["criteria"]) if last else []

    @staticmethod
    def _message_json(x: dict) -> dict:
        return {"key": f"{x.get('at', 0)}|{x['type']}|{x['round']}|{x['from']}",
                "type": x["type"], "from": x["from"], "to": x["to"], "round": x["round"],
                "time": time.strftime("%H:%M:%S", time.localtime(x["at"])) if isinstance(x.get("at"), (int, float)) else "",
                "body": x["body"], "raw": json.dumps(x, ensure_ascii=False, indent=1)}


# ---------------------------------------------------------------------------- the demo's supervisor
class ScriptedSupervisor:
    """A supervisor with no AI, for the demo and tests: it gives the goal to the agent's first project and
    worker, follows up on a partial or unreadable report, asks you when a worker is blocked, and is done
    when a report says so. It answers in the protocol, like any supervisor."""
    name = "scripted"
    label = "Built-in demo supervisor (no AI)"
    language = "English"
    instructions = ""

    def ask(self, system: str, text: str, schema: dict) -> dict:
        if schema is AGENT_DRAFT_SCHEMA:
            return self._describe(text)
        payload = json.loads(text)
        agent, messages = payload["agent"], payload["messages"]
        blank = {"project": "", "agent": "any", "slot": "", "goal": "", "changes": [],
                 "constraints": [], "acceptance": []}
        if agent.get("slots"):
            return self._with_sub_agents(agent, messages, blank, payload.get("plan", ""))
        last = messages[-1] if messages else None
        reports = [x for x in messages if x["type"] == REPORT]
        criteria = lambda met, evidence: [{"criterion": c, "met": met, "evidence": evidence}
                                          for c in agent["success_criteria"]]
        task = lambda goal, changes: dict(blank, project=agent["projects"][0], agent=agent["workers"][0], goal=goal,
                                          changes=changes, constraints=list(agent["constraints"]),
                                          acceptance=list(agent["success_criteria"]))
        decide = lambda action, assessment, met=False, evidence="", t=None, question="", summary="": {
            "action": action, "assessment": assessment, "criteria": criteria(met, evidence), "task": t or blank,
            "question": question, "summary": summary}
        if last and last["type"] == REPORT:
            r = last["body"]
            if r["status"] == "done":
                return decide("done", "The worker reports the goal done.", True, r["summary"], summary=r["summary"])
            if r["status"] in ("blocked", "failed"):
                question = r["questions"][0] if r["questions"] else f"The worker is {r['status']}: {r['summary']}"
                return decide("ask", f"The worker is {r['status']}.", question=question)
            return decide("send", "The work isn't finished yet.",
                          t=task("Finish what is left of: " + agent["goal"],
                                 ["Continue from where the last step stopped", "End with the report block"]))
        if last and last["type"] == NOTE and last["from"] == YOU and reports:
            return decide("send", "The developer added guidance.", t=task(agent["goal"], [last["body"]["text"]]))
        if last and last["type"] == NOTE and last["from"] == TERMINALL and last["round"] > 0:
            return decide("ask", "The last step didn't give an answer.", question="How should I go on?")
        guidance = [x["body"]["text"] for x in messages if x["type"] == NOTE and x["from"] == YOU]
        return decide("send", "Nothing has been done yet.", t=task(agent["goal"], guidance))

    @staticmethod
    def _with_sub_agents(agent: dict, messages: list[dict], blank: dict, plan: str = "") -> dict:
        """The demo's agent with sub-agents, whatever they are called: the one whose answer is the plan (if there is
        one) writes a plan and revises it once, then the first other sub-agent builds it (from steps written out of the plan)
        and tests it, and the goal is delivered. It asks you when a worker is blocked or a step got no answer."""
        subs = agent["slots"]
        keeper = next((s for s in subs if s.get("keeps_plan")), None)
        builders = [s for s in subs if s is not keeper] or subs
        reports = [x["body"] for x in messages if x["type"] == REPORT]
        last = messages[-1] if messages else None
        plans = [r for r in reports if keeper and r.get("slot") == keeper["slot"]]
        builds = [r for r in reports if r.get("slot") in {b["slot"] for b in builders}]
        project = agent["projects"][0]
        ask = lambda question: {"action": "ask", "assessment": "", "criteria": [], "task": blank, "question": question,
                                "summary": ""}

        def step(sub, goal, changes, assessment=""):
            return {"action": "send", "assessment": assessment, "criteria": [], "question": "", "summary": "",
                    "task": dict(blank, project=project, agent=sub["worker"], slot=sub["slot"],
                                 goal=goal, changes=changes, constraints=list(agent["constraints"]), acceptance=[])}
        if last and last["type"] == NOTE and last["from"] == TERMINALL and last["round"] > 0:
            return ask("A step got no answer. How should I go on?")
        if reports and reports[-1]["status"] in ("blocked", "failed"):
            r = reports[-1]
            return ask(r["questions"][0] if r["questions"] else f"A worker is {r['status']}: {r['summary']}")
        if keeper and not plans:
            return step(keeper, "Write an implementation plan for: " + agent["goal"],
                        ["List the steps, the files to change, the risks, and the tests that prove it works"],
                        assessment="Nothing is planned yet.")
        if keeper and len(plans) == 1:
            return step(keeper, "Revise your plan", ["Add a test for each change the plan makes"],
                        assessment="The plan doesn't say how each change is tested.")
        if not builds:
            # the plan's steps in the supervisor's words: the developer never sees the plan itself (no AI here:
            # its sentences, without the report block, become the steps)
            said = " ".join(re.sub(r"<terminall-report>.*?</terminall-report>", " ", plan, flags=re.S).split())
            steps = [re.split(r"\.\s", x)[0].strip(" .")                  # each step's first sentence
                     for x in re.findall(r"(?:^|\s)\d+\.\s+(.*?)(?=\s+\d+\.\s|$)", said)][:8]
            changes = [x[0].upper() + x[1:] for x in steps if x] if keeper else []
            return step(builders[0], agent["goal"], changes or ["Make the whole change the goal describes"],
                        assessment="The plan is agreed; its steps are written out for the developer." if keeper
                        else "Nothing is done yet.")
        if len(builds) == 1:
            return step(builders[0], "Run the whole test suite, add the tests the work calls for, fix what fails, and "
                        "commit", [], assessment="It is built; now it is tested.")
        criteria = [{"criterion": c, "met": True, "evidence": builds[-1]["summary"]} for c in agent["success_criteria"]]
        where = f" on {agent['branch']}" if agent.get("branch") else ""
        return {"action": "done", "assessment": "Built and tested.", "criteria": criteria, "task": blank, "question": "",
                "summary": f"Delivered{where}: {builds[-1]['summary']}"}

    @staticmethod
    def _describe(text: str) -> dict:
        """The demo's form from a description: the projects it names, the workers it names (both when it names
        none), "done when …" as the success criteria and "don't …" as constraints. No AI: plain text rules."""
        head, _, description = text.partition("\n\nDescription:\n")
        names = json.loads(head.removeprefix("Open projects: "))
        low = description.lower()
        criteria, constraints, goal = [], [], []
        for sentence in re.split(r"(?<=[.!?])\s+|\n+", description):
            s = sentence.strip()
            if not s:
                continue
            m = re.match(r"(?i)(?:it is )?done when\s+(.*)", s)
            if m:
                criteria += [c.strip(" .") for c in re.split(r",|\band\b", m.group(1)) if c.strip(" .")]
            elif re.match(r"(?i)(?:don't|do not|never)\b", s):
                constraints.append(s.rstrip("."))
            else:
                goal.append(s)
        agents = [a for a in ("claude", "codex") if a in low]
        # the name: the goal's first words, without "In <project>," and "have Claude/Codex"
        words = re.sub(r"(?i)^in [\w-]+,?\s*|\b(?:have|use|with) (?:claude|codex)\b\s*", "", " ".join(goal))
        return {"name": " ".join(re.findall(r"[\w-]+", words)[:3]).capitalize() or "New agent", "role": "",
                "goal": " ".join(goal) or description.strip(), "criteria": criteria or ["The goal is reached"],
                "constraints": constraints,
                "projects": [n for n in names if re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", description, re.I)],
                "agents": agents, "rounds": 6, "questions": []}
