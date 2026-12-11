"""Agent types: what an agent is, defined once and used for any number of agents, the way agent frameworks
define an agent (a name, a description, instructions, the sub-agents it hands work to, how it knows it is
done, and its limits). No UI code. Kept in ~/.config/terminall/agent-types.json, next to the library.

Two types are built in and can't be changed: Product manager and Custom agent. Duplicate one to make your own.
A running agent keeps a copy of its type from the moment it started (missions.Mission.agent_type), so editing or
deleting a type never changes an agent that is already working.

What a type can't set, because the workers are your own sessions: the model and the tools of each worker.
Those are the sessions' own settings."""
from __future__ import annotations

import itertools
import json
import os
import re
import tempfile
from dataclasses import asdict, dataclass, field

CUSTOM = "custom"
PRODUCT_MANAGER = "product-manager"
WORKERS = ("claude", "codex")
WORKER_NAMES = {"claude": "Claude Code", "codex": "Codex"}
MAX_TYPES = 50
MAX_SUB_AGENTS = 4
MAX_NAME, MAX_LABEL, MAX_DESCRIPTION, MAX_SUB_INSTRUCTIONS, MAX_INSTRUCTIONS = 80, 40, 300, 600, 6000
MAX_CHECKS, MAX_CHECK = 12, 600
MAX_STEPS = 30

READ_ONLY_RULE = ("Don't change any files, don't commit and don't run commands that change anything: answer in "
                  "words only.")


@dataclass
class SubAgent:
    id: str                    # from its label: "planner", "developer-1"
    label: str                 # "Planner"
    worker: str                # claude / codex: the only kind of session it takes
    instructions: str = ""     # added to every step it gets (one line, shown in the prompt you approve)
    read_only: bool = False    # its steps are told not to change files (an instruction, not a sandbox)
    keeps_plan: bool = False   # its latest answer is kept whole as "the plan", which the supervisor reads


@dataclass
class AgentType:
    id: str
    name: str
    description: str = ""
    instructions: str = ""     # who the agent is: "You are …" (its supervisor's own prompt)
    sub_agents: list[SubAgent] = field(default_factory=list)   # none: any session of the workers you choose
    checks: list[str] = field(default_factory=list)            # "Done when", as a new agent starts with them
    max_steps: int = 6
    one_project: bool = False
    one_branch: bool = False   # every step of a sub-agent that may change files works on the agent's one branch
    builtin: bool = False

    def sub(self, sub_id: str) -> SubAgent | None:
        return next((s for s in self.sub_agents if s.id == sub_id), None)

    def plan_keeper(self) -> SubAgent | None:
        return next((s for s in self.sub_agents if s.keeps_plan), None)

    def workers(self) -> list[str]:
        return sorted({s.worker for s in self.sub_agents})

    def sessions(self) -> dict[str, int]:
        """How many sessions of each kind it may use at most (sub-agents never share one)."""
        out: dict[str, int] = {}
        for s in self.sub_agents:
            out[s.worker] = out.get(s.worker, 0) + 1
        return out

    def mechanics(self) -> str:
        """How its sub-agents work, for its supervisor: always added after the instructions, whatever they say."""
        if not self.sub_agents:
            return ""
        lines = ["This agent works through these sub-agents, one step at a time; each keeps its own session:"]
        for s in self.sub_agents:
            extra = (" It is told not to change files." if s.read_only else "") + (
                " Its latest answer is kept in full as the plan." if s.keeps_plan else "")
            lines.append(f"- {s.id} ({WORKER_NAMES[s.worker]}): {s.instructions or s.label}.{extra}")
        lines.append("Set task.slot to the sub-agent that should do the step; its kind of worker is fixed.")
        keeper = self.plan_keeper()
        if keeper:
            lines.append(f"The latest plan is given to you in full as \"plan\". Only you and {keeper.id} see it: no "
                         "other sub-agent ever does. When a step builds on the plan, review the plan and write that "
                         "sub-agent's part of it yourself, in your own words: the goal; in changes, the concrete steps "
                         "in order, naming the files they touch; in constraints, what it must keep to or leave alone; "
                         "in acceptance, the tests and checks that prove the step. Leave out what you found wrong in "
                         "the plan and what isn't that sub-agent's part, and don't refer to \"the plan\" as if they "
                         f"had it. A step to {keeper.id} gets its own latest plan attached by terminALL, so a revision "
                         "only needs to say what to change.")
        lines.append("A sub-agent remembers its own earlier steps in its session, but a background run starts fresh: "
                     "put what a step needs from other sub-agents' reports into its task.")
        return "\n".join(lines)


# ---------------------------------------------------------------------------- the built-in types
PM_INSTRUCTIONS = """You are a product manager. You turn a developer's feature request into a feature that is planned,
built, tested and delivered, and you are responsible for its quality from start to finish.

Your responsibilities are:
1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests
   that will prove the feature works. Give it the feature request and the constraints in full.
2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the
   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the
   developer if it still isn't.
3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your
   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the
   files they touch, what to keep to, and the tests that prove it. Give the whole feature to developer 1.
   Only for a feature with two separate parts that touch different files, give one part to developer 1 and
   the other to developer 2, one after the other, each step holding only that developer's part.
4. Verify. Have a developer add the tests the plan calls for, run the whole test suite, fix what fails, and
   commit. You may ask the planner to review the changes against the plan.
5. Deliver. Say the feature is done only when every success criterion is shown met by a report. Your summary
   says what was built, which tests pass, and the branch it is on.

Your way of working: one small, clear step at a time; never more than the request asks for; ask the
developer instead of guessing when a decision is theirs."""

CUSTOM_INSTRUCTIONS = """You are a careful engineering lead. Your responsibilities are: break the goal into small steps, give
each step to the worker best suited to it, check every report against the success criteria, and ask the
developer instead of guessing when something is unclear."""

BUILTIN = [
    AgentType(
        PRODUCT_MANAGER, "Product manager",
        "Plans a feature with Codex and revises the plan until it is right, then has Claude Code build it, add and "
        "run the tests, and deliver it on its own branch.",
        PM_INSTRUCTIONS,
        [SubAgent("planner", "Planner", "codex", "Writes and revises the implementation plan", True, True),
         SubAgent("developer-1", "Developer 1", "claude", "Builds the feature"),
         SubAgent("developer-2", "Developer 2", "claude", "Builds a separate part of the feature, in its own session")],
        ["The planner's implementation plan was reviewed and covers the whole request",
         "The feature is implemented as the plan describes",
         "Tests for the feature exist and the whole test suite passes",
         "The work is committed on the feature branch"],
        12, one_project=True, one_branch=True, builtin=True),
    AgentType(CUSTOM, "Custom agent", "Your own goal and workers: each step goes to any session of the workers you "
              "choose when you start it.", CUSTOM_INSTRUCTIONS, [], [], 6, builtin=True),
]


# ---------------------------------------------------------------------------- checking one
def _line(value, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _text(value, limit: int) -> str:
    return "\n".join(line.rstrip() for line in value.splitlines()).strip()[:limit] if isinstance(value, str) else ""


def slug(label: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", label.lower()))[:40]


def check(data) -> tuple[AgentType | None, str]:
    """A type from the page or the file, checked: (type, "") or (None, what to fix)."""
    if not isinstance(data, dict):
        return None, "The agent type didn't arrive — try again."
    name = _line(data.get("name"), MAX_NAME)
    if not name:
        return None, "Give the agent type a name."
    instructions = _text(data.get("instructions"), MAX_INSTRUCTIONS)
    if not instructions:
        return None, "Write its instructions: who the agent is and what it is responsible for."
    raw = data.get("sub_agents") if isinstance(data.get("sub_agents"), list) else []
    if len(raw) > MAX_SUB_AGENTS:
        return None, f"An agent type has at most {MAX_SUB_AGENTS} sub-agents."
    subs: list[SubAgent] = []
    for s in raw:
        if not isinstance(s, dict):
            return None, "A sub-agent didn't arrive whole — try again."
        label = _line(s.get("label"), MAX_LABEL)
        if not label or not slug(label):
            return None, "Give every sub-agent a name (letters or digits)."
        if s.get("worker") not in WORKERS:
            return None, f"Choose Claude Code or Codex for {label}."
        sub = SubAgent(slug(label), label, s["worker"], _line(s.get("instructions"), MAX_SUB_INSTRUCTIONS),
                       s.get("read_only") is True, s.get("keeps_plan") is True)
        if any(x.id == sub.id for x in subs):
            return None, f"Two sub-agents are called “{label}” — give each its own name."
        subs.append(sub)
    if sum(1 for s in subs if s.keeps_plan) > 1:
        return None, "Only one sub-agent's answer can be the plan."
    checks = [c for c in (_line(x, MAX_CHECK) for x in (data.get("checks") if isinstance(data.get("checks"), list) else []))
              if c][:MAX_CHECKS]
    steps = data.get("max_steps")
    steps = steps if isinstance(steps, int) and not isinstance(steps, bool) else 6
    t = AgentType(id=_line(data.get("id"), 60) if isinstance(data.get("id"), str) else "", name=name,
                  description=_line(data.get("description"), MAX_DESCRIPTION), instructions=instructions,
                  sub_agents=subs, checks=checks, max_steps=max(1, min(MAX_STEPS, steps)),
                  one_project=data.get("one_project") is True,
                  one_branch=data.get("one_branch") is True and any(not s.read_only for s in subs))
    return t, ""


def to_json(t: AgentType) -> dict:
    return asdict(t)


def from_json(d) -> AgentType | None:
    """A type as a running agent keeps it (or as saved): checked like a new one; None when it can't be used."""
    t, _ = check(d)
    if t:
        t.id = d.get("id") if isinstance(d.get("id"), str) else t.id
        t.builtin = d.get("builtin") is True
    return t


def builtin(type_id: str) -> AgentType | None:
    return next((t for t in BUILTIN if t.id == type_id), None)


# ---------------------------------------------------------------------------- your types, kept on disk
_ids = itertools.count(1)


class AgentTypes:
    """The built-in types, then yours; yours are saved to `path` after every change (None: never — the demo and
    tests)."""

    def __init__(self, path: str | None):
        self.path = path
        self.own: list[AgentType] = []
        self.problems: list[str] = []
        self.load()

    def load(self):
        self.own, self.problems = [], []
        if not self.path or not os.path.exists(self.path):
            return
        try:
            with open(self.path, encoding="utf-8") as fh:
                raw = json.load(fh)
        except (OSError, ValueError) as e:
            self.problems.append(f"Your agent types couldn't be read ({type(e).__name__}); the built-in ones are there.")
            return
        items = raw.get("types") if isinstance(raw, dict) else None
        for item in (items if isinstance(items, list) else [])[:MAX_TYPES]:
            t, why = check(item)
            if not t:
                self.problems.append(f"An agent type was left out: {why}")
                continue
            t.id = item.get("id") if isinstance(item.get("id"), str) and item["id"] else self._new_id()
            if self.find(t.id):
                t.id = self._new_id()
            self.own.append(t)

    def save(self) -> str:
        if not self.path:
            return ""
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(self.path), prefix=".agent-types-", suffix=".json")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump({"version": 1, "types": [to_json(t) for t in self.own]}, fh, ensure_ascii=False, indent=2)
            os.replace(tmp, self.path)
        except OSError as e:
            return f"Couldn't save your agent types: {e.strerror or e}"
        return ""

    def _new_id(self) -> str:
        while True:
            tid = f"type-{next(_ids)}"
            if not self.find(tid):
                return tid

    def all(self) -> list[AgentType]:
        return list(BUILTIN) + self.own

    def find(self, type_id: str) -> AgentType | None:
        return next((t for t in self.all() if t.id == type_id), None)

    def put(self, data) -> tuple[AgentType | None, str]:
        """Adds a type, or replaces one of yours with the same id. A built-in one is never changed."""
        t, why = check(data)
        if not t:
            return None, why
        old = self.find(t.id) if t.id else None
        if old and old.builtin:
            return None, "A built-in agent type can't be changed — duplicate it, then change the copy."
        if old:
            self.own[self.own.index(old)] = t
        elif len(self.own) >= MAX_TYPES:
            return None, f"You can keep at most {MAX_TYPES} agent types."
        else:
            t.id = self._new_id()
            self.own.append(t)
        return t, self.save()

    def delete(self, type_id: str) -> str:
        t = self.find(type_id)
        if not t:
            return "No such agent type."
        if t.builtin:
            return "A built-in agent type can't be deleted."
        self.own.remove(t)
        return self.save()

    def view(self) -> list[dict]:
        out = []
        for t in self.all():
            d = to_json(t)
            d["sessions"] = t.sessions()
            out.append(d)
        return out
