"""Agents: a goal the user defines once, worked towards round by round by a supervisor that gives tasks to
Claude Code and Codex sessions and reads their reports (supervisor.py runs it). This module holds only
what an agent is, how it is checked when created, and how it is saved and restored. No UI code.

Each step is an ordinary task card (drafts.Card, owner = the agent's id), so it goes through the same
approval and the same checks before typing as any other card. Nothing is typed before you approve a step,
unless you created the agent to run on its own; even then it stays within its projects, its kinds of
worker and its number of rounds, and it stops for you whenever a step is blocked, uncertain, interrupted
or unanswered. It never retries on its own, and after a restart it comes back paused."""
from __future__ import annotations

import dataclasses
import itertools
import time
from dataclasses import dataclass, field

import re

from . import protocol
from . import types as agent_types
from .types import CUSTOM, AgentType

# What an agent is doing
PLANNING = "planning the next step"       # the supervisor is (or is about to be) asked what to do next
STEP = "step under way"                   # its current step is being sent, or worked on by a worker
APPROVAL = "waiting for you to approve the step"
NEEDS_YOU = "needs you"                   # a question, a blocked step, a turn with no answer, the round limit
DONE = "done"
FAILED = "failed"
STOPPED = "stopped"
ACTIVE = (PLANNING, STEP, APPROVAL)
OVER = (DONE, FAILED, STOPPED)

ASK_EACH = "ask"          # every step waits for your approval (the default)
ON_ITS_OWN = "auto"       # steps are sent without asking, within the agent's limits
MODES = (ASK_EACH, ON_ITS_OWN)

MAX_NAME, MAX_TEXT, MAX_GOAL = 80, 600, 2000
MAX_INSTRUCTIONS = 6000
MAX_LIST = 12
ROUNDS, MAX_ROUNDS = 6, 30
MAX_MESSAGES = 200        # envelopes kept in an agent's log
KEEP = 20                 # agents kept (the newest)

_ids = itertools.count(1)


@dataclass
class Mission:
    id: str
    name: str
    role: str                                   # who the supervisor is ("a careful release engineer")
    goal: str
    criteria: list[str] = field(default_factory=list)       # success criteria: when the goal counts as reached
    constraints: list[str] = field(default_factory=list)
    projects: list[dict] = field(default_factory=list)      # [{name, root}] it may give tasks in
    agents: list[str] = field(default_factory=list)         # "claude" / "codex": the workers it may use
    mode: str = ASK_EACH
    rounds: int = ROUNDS                        # rounds it may use before it asks you for more
    limit: int = ROUNDS                         # the current limit (grows by `rounds` when you allow more)
    state: str = PLANNING
    note: str = ""
    round: int = 0                              # the last step's round (0 before the first)
    card: str = ""                              # the current step's card id
    reported: str = ""                          # the card whose answer was read already
    paused: bool = False
    messages: list[dict] = field(default_factory=list)      # protocol envelopes, oldest first
    created: float = 0.0
    finished: float = 0.0
    supervisor: str = ""                        # who supervised it last (a provider's label)
    kind: str = CUSTOM                          # the id of its agent type (types.py)
    agent_type: dict = field(default_factory=dict)   # a copy of that type as it was when it started: all it reads
    slots: dict = field(default_factory=dict)   # slot id -> {sid, name, root}: the session it is bound to
    plan: str = ""                              # the planner's latest answer, in full (capped)
    plan_round: int = 0
    plan_cut: int = 0                           # characters of the plan's start that didn't fit
    branch: str = ""                            # the branch every developer step works on ("" for none)
    instructions: str = ""                      # the agent's own instructions ("You are …"), from the form

    def type(self) -> AgentType:
        """Its agent type, from the copy it keeps (the built-in one of its id, or a custom agent, if the copy
        can't be read)."""
        cached = self.__dict__.get("_type")
        if cached is not None and cached[0] is self.agent_type:
            return cached[1]
        t = (agent_types.from_json(self.agent_type) if self.agent_type else None) or agent_types.builtin(self.kind) \
            or agent_types.builtin(CUSTOM)
        self.__dict__["_type"] = (self.agent_type, t)
        return t

    def definition(self) -> dict:
        """What the supervisor is told the agent is (no folder paths: only project and session names)."""
        t = self.type()
        d = {"name": self.name, "type": t.name, "role": self.role, "goal": self.goal,
             "success_criteria": self.criteria, "constraints": self.constraints,
             "projects": [p["name"] for p in self.projects], "workers": self.agents, "round": self.round,
             "max_rounds": self.limit}
        if t.sub_agents:
            d["slots"] = [{"slot": s.id, "worker": s.worker, "does": s.instructions or s.label,
                           "told_not_to_change_files": s.read_only, "keeps_plan": s.keeps_plan,
                           "session": (self.slots.get(s.id) or {}).get("name") or "none yet"} for s in t.sub_agents]
        if self.branch:
            d["branch"] = self.branch
        if self.plan_cut:
            d["plan_cut"] = (f"The plan's first {self.plan_cut} characters didn't fit: the plan you get starts after "
                             "them. Ask the planner for a shorter plan if what is missing matters; until a plan fits, "
                             "every step waits for the developer's approval.")
        return d

    def project_names(self) -> list[str]:
        return [p["name"] for p in self.projects]

    def root_of(self, name: str) -> str:
        return next((p["root"] for p in self.projects if p["name"].casefold() == name.casefold()), "")

    def add(self, message: dict):
        self.messages.append(message)
        self.messages = self.messages[-MAX_MESSAGES:]

    def set(self, state: str, note: str = ""):
        self.state, self.note = state, note


def _line(value, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _lines(value) -> list[str]:
    if isinstance(value, str):
        value = value.splitlines()
    if not isinstance(value, list):
        return []
    return [t for t in (_line(x, MAX_TEXT) for x in value) if t][:MAX_LIST]


def new_mission(data: dict, known: dict[str, str], now: float | None = None,
                agent_type: AgentType | None = None) -> tuple[Mission | None, str]:
    """An agent of `agent_type` (a custom agent when None) from the page, checked: (mission, "") or (None, what
    to fix). known: the open projects, root -> name; only those can be chosen. The agent keeps a copy of its type."""
    if not isinstance(data, dict):
        return None, "The form didn't arrive — try again."
    kind = agent_type or agent_types.builtin(CUSTOM)
    name, goal = _line(data.get("name"), MAX_NAME), _line(data.get("goal"), MAX_GOAL)
    if not name:
        return None, "Give the agent a name."
    if not goal:
        return None, "Write the agent's goal."
    criteria = _lines(data.get("criteria")) or list(kind.checks)
    if not criteria:
        return None, "Write at least one success criterion: how the agent tells that the goal is reached."
    roots = data.get("projects") if isinstance(data.get("projects"), list) else []
    projects, seen = [], set()
    for root in roots:
        if isinstance(root, str) and root in known and root not in seen:
            seen.add(root)
            projects.append({"name": known[root], "root": root})
    if not projects:
        return None, "Choose at least one open project for the agent to work in."
    if len({p["name"].casefold() for p in projects}) < len(projects):
        return None, "Two of the chosen projects have the same name — choose only one of them."
    if kind.one_project and len(projects) != 1:
        return None, f"A {kind.name.lower()} works in one project — choose only one."
    if kind.sub_agents:                             # its workers are its sub-agents'
        agents = kind.workers()
    else:
        agents = [a for a in ("claude", "codex") if isinstance(data.get("agents"), list) and a in data["agents"]]
    if not agents:
        return None, "Choose which workers the agent may use: Claude Code, Codex or both."
    mode = data.get("mode") if data.get("mode") in MODES else ASK_EACH
    rounds = data.get("rounds")
    rounds = rounds if isinstance(rounds, int) and not isinstance(rounds, bool) else kind.max_steps or ROUNDS
    rounds = max(1, min(MAX_ROUNDS, rounds))
    now = time.time() if now is None else now
    m = Mission(id=f"agent-{next(_ids)}", name=name, role=_line(data.get("role"), MAX_TEXT), goal=goal,
                criteria=criteria, constraints=_lines(data.get("constraints")), projects=projects, agents=agents,
                mode=mode, rounds=rounds, limit=rounds, created=now, kind=kind.id,
                agent_type=agent_types.to_json(kind))
    own = data.get("instructions")
    own = "\n".join(line.rstrip() for line in own.splitlines()).strip() if isinstance(own, str) else ""
    m.instructions = own[:MAX_INSTRUCTIONS] or kind.instructions
    if kind.one_branch:                             # every step that may change files works on one branch, named here
        slug = "-".join(re.findall(r"[a-z0-9]+", name.lower()))[:40] or "feature"
        m.branch = f"feature/{slug}"
    return m, ""


# ---------------------------------------------------------------------------- saved with the task cards
_FIELDS = [f.name for f in dataclasses.fields(Mission)]


def to_json(m: Mission) -> dict:
    return {k: getattr(m, k) for k in _FIELDS}


def from_json(d) -> Mission | None:
    """An agent as it was saved, or None when the record is unusable. Unknown fields are ignored."""
    if not isinstance(d, dict) or not isinstance(d.get("id"), str) or not isinstance(d.get("goal"), str):
        return None
    defaults = Mission(id=d["id"], name="", role="", goal="")
    kw = {}
    for name in _FIELDS:
        value = d.get(name, getattr(defaults, name))
        want = type(getattr(defaults, name))
        if want is float and isinstance(value, int) and not isinstance(value, bool):
            value = float(value)
        if not isinstance(value, want) or (want is int and isinstance(value, bool)):
            value = getattr(defaults, name)
        kw[name] = value
    kw["projects"] = [p for p in kw["projects"] if isinstance(p, dict) and isinstance(p.get("name"), str)
                      and isinstance(p.get("root"), str)]
    kw["agents"] = [a for a in kw["agents"] if a in ("claude", "codex")]
    kw["messages"] = [x for x in kw["messages"] if protocol.is_envelope(x)][-MAX_MESSAGES:]
    kw["slots"] = {k: v for k, v in kw["slots"].items() if isinstance(v, dict) and isinstance(v.get("sid"), str)}
    if kw["mode"] not in MODES:
        kw["mode"] = ASK_EACH
    if kw["state"] not in ACTIVE + OVER + (NEEDS_YOU,):
        kw["state"] = NEEDS_YOU
    return Mission(**kw)


def restored(m: Mission) -> Mission:
    """What a saved agent becomes after a restart: one that was under way comes back paused, to be resumed
    by you; nothing it does continues because terminALL restarted."""
    if m.state not in OVER:
        m.paused = True
        if not m.note.startswith("terminALL restarted"):
            m.note = "terminALL restarted while this agent was under way. Check its last step, then resume it."
    return m


def bump_ids(missions: list[Mission]):
    """New agents get ids after the restored ones."""
    global _ids
    top = 0
    for m in missions:
        tail = m.id.rsplit("-", 1)[-1]
        if tail.isdigit():
            top = max(top, int(tail))
    current = next(_ids)
    _ids = itertools.count(max(top + 1, current))
