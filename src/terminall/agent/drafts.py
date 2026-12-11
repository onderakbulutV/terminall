"""Task cards: one per project, with the prompt that will be sent and the session it goes to. No UI
code and no side effects: drafting, editing and routing never touch a terminal.

A card is approved for an exact prompt and an exact session. Changing either (an edit, another
target) takes the approval back; dispatch.py checks the binding again before anything is typed."""
from __future__ import annotations

import hashlib
import itertools
import os
import time
from dataclasses import dataclass, field
from typing import ClassVar

from ..claude.session import AGENT_LABEL, Session
from ..messaging import clean_command
from ..store import Store
from .protocol import REPORT_INSTRUCTION

# Card states, in the order a card usually moves through them
WAITING = "waiting for the earlier step"   # a later step of a chain: its input isn't there yet
NEEDS_INPUT = "needs input"          # no project or no session yet: the note says what is needed
AWAITING = "awaiting approval"
SENDING = "sending"                  # approved: being checked and typed
STAGED = "staged"                    # typed into the session's input box, not submitted yet
SUBMITTED = "submitted"              # Enter sent; waiting to see the prompt in the session's record
RUNNING = "running in the background"   # a background run is working on it (no window)
ASKING = "waiting for your answer"   # a background run asks to run a command or change a file
DELIVERED = "delivered"              # the session recorded exactly this prompt
UNCERTAIN = "delivery uncertain"     # it may or may not have arrived: review before a retry
BLOCKED = "blocked"                  # nothing was sent, or the text is still in the box: the note says why
FAILED = "failed"
STATES = (WAITING, NEEDS_INPUT, AWAITING, SENDING, STAGED, SUBMITTED, RUNNING, ASKING, DELIVERED, UNCERTAIN, BLOCKED,
          FAILED)
APPROVABLE = (AWAITING, BLOCKED, FAILED)          # UNCERTAIN only with an explicit retry
IN_FLIGHT = (SENDING, STAGED, SUBMITTED, RUNNING, ASKING)

SECTIONS = ("goal", "changes", "constraints", "acceptance")
SECTION_TITLES = {"goal": "Goal", "changes": "Requested changes", "constraints": "Constraints",
                  "acceptance": "Acceptance criteria"}
MAX_ITEM = 600        # characters per line item
MAX_ITEMS = 12        # items per section
MAX_PROMPT = 6000     # characters in the outgoing prompt (without an earlier step's answer and the rules)
MAX_INPUT = 12000     # characters of an earlier step's answer attached to a later step

# How a chain (steps where one session's answer feeds the next) was approved
CHAIN_STEPS = "steps"     # each step's prompt still needs its own approval
CHAIN_AUTO = "auto"       # every step is sent as soon as the earlier one has answered
BACKGROUND = "background:"     # the id of a "session" that is a background run (no window): background:claude

_ids = itertools.count(1)


@dataclass(frozen=True)
class Target:
    """A live session a card can go to, and what must still be true when it is sent."""
    sid: str
    name: str
    agent: str            # claude / codex
    pid: int | None
    tty: str
    root: str             # the repository (or folder) it works in
    linked: bool = True   # its history is known, so delivery can be confirmed

    @property
    def label(self) -> str:
        if is_background(self):
            return f"{AGENT_LABEL.get(self.agent, self.agent)} · in the background (no window)"
        return f"{AGENT_LABEL.get(self.agent, self.agent)} · {self.name} ({self.tty})"


def is_background(t: Target | None) -> bool:
    return bool(t) and t.sid.startswith(BACKGROUND)


def background_target(agent: str, root: str) -> Target:
    """A run terminALL starts for the card in `root`, without a window, and that ends when it is done."""
    return Target(BACKGROUND + agent, "background", agent, None, "", root)


def identity(t: Target) -> tuple:
    """What makes a target the same session: the same id, process, window, provider and repository (what
    an approval is bound to). Its name and history link can change without making it another session."""
    return t.sid, t.pid, t.tty, t.agent, t.root


@dataclass
class Project:
    name: str
    root: str
    sessions: list[Target] = field(default_factory=list)
    nearby: list[Target] = field(default_factory=list)    # sessions working in a folder that contains it
    background: list[Target] = field(default_factory=list)  # the agents that can run here without a window


@dataclass
class Card:
    id: str
    project: str                       # as the request named it; resolved to `root` by routing
    goal: str
    changes: list[str] = field(default_factory=list)
    constraints: list[str] = field(default_factory=list)
    acceptance: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    source: str = ""                   # the part of the user's request it came from
    rules: str = ""                    # added to every prompt (Settings › Agent), e.g. how to write commits
    agent: str = ""                    # "claude" / "codex" when the request said which; "" for either
    chain: str = ""                    # cards of one chain share it ("" for a card on its own)
    step: int = 0                      # 1, 2, … in its chain
    after: str = ""                    # the card whose answer this one needs
    chain_mode: str = ""               # "" until the chain is approved, then CHAIN_STEPS or CHAIN_AUTO
    chain_rev: str = ""                # the chain revision (chain_revision()) it was approved for
    input: str = ""                    # the earlier step's answer, attached verbatim (one line)
    input_from: str = ""               # which session it came from
    input_cut: int = 0                 # characters of the answer that didn't fit
    root: str = ""
    target: Target | None = None
    choices: list[Target] = field(default_factory=list)    # sessions to pick from when there are several
    projects: list[Project] = field(default_factory=list)  # projects to pick from when the name didn't match
    state: str = NEEDS_INPUT
    note: str = ""
    approved: str = ""                 # binding() of what was approved
    sending_text: str = ""             # what is about to be typed (saved before typing, cleared after)
    sent_text: str = ""                # exactly what was typed
    sent_at: float = 0.0
    sent_before: list = field(default_factory=list)   # [ts] of prompts with the same text recorded before sending
    sent_floor: float = 0.0            # the session record's latest time just before sending (its own clock)
    log: list[tuple[float, str, str]] = field(default_factory=list)   # (time, state, note)
    owner: str = ""                    # the agent (missions.py) this card is a step of ("" for a card of the chat)
    round: int = 0                     # which of that agent's rounds it is
    slot: str = ""                     # the agent's sub-agent (kinds.py) that does it ("" for none)
    only: list = field(default_factory=list)    # session ids it may go to ([]: any): the slot's own session
    avoid: list = field(default_factory=list)   # session ids it may not go to: other slots' sessions
    finished: float = 0.0              # a chain's last step: when its session's turn was seen over (saved, so a
                                       # finished chain stays finished after a restart or once the session closes)
    # a background run's (target is_background): its own session id, its final answer, what it did
    # ([time, kind, text]) and the approvals it waits for ([{id, kind, title, detail}])
    run_session: str = ""
    run_answer: str = ""
    run_log: list = field(default_factory=list)
    run_approvals: list = field(default_factory=list)
    # what its run changed in the worktree: the snapshot taken before it started (git.snapshot, plus the
    # other sessions seen there; {} when none was taken) and, once it ended, the summary of the difference
    # ({state: complete | unavailable | incomplete, ...}; {} while it runs)
    run_start: dict = field(default_factory=dict)
    run_changes: dict = field(default_factory=dict)
    # Why the chosen session can't take the card any more ("" while it can): it closed, or its id now names
    # another process. Worked out again from the open sessions on every refresh, so it isn't saved.
    target_lost: ClassVar[str] = ""

    def prompt(self) -> str:
        return render(self)

    def binding(self) -> str:
        t = self.target
        who = f"{t.sid}|{t.pid}|{t.tty}|{t.agent}|{t.root}" if t else ""
        return hashlib.sha256(f"{self.prompt()}\n{who}".encode()).hexdigest()

    def set_state(self, state: str, note: str = "", now: float | None = None):
        self.state, self.note = state, note
        self.log.append((time.time() if now is None else now, state, note))
        self.log = self.log[-30:]


def new_card(project: str, goal: str, changes=(), constraints=(), acceptance=(), assumptions=(), source="") -> Card:
    clip = lambda items: [one(x) for x in items if one(x)][:MAX_ITEMS]
    return Card(id=f"card-{next(_ids)}", project=one(project)[:80], goal=one(goal), changes=clip(changes),
                constraints=clip(constraints), acceptance=clip(acceptance), assumptions=clip(assumptions),
                source=one(source))


def one(text) -> str:
    """One line of plain text: whatever could press keys is dropped (the prompt is typed into a terminal)."""
    return clean_command(str(text or ""))[:MAX_ITEM]


def render(card: Card) -> str:
    """The exact text that is typed into the session. The send path takes one line, so the sections
    follow each other on a single line, each list numbered."""
    parts = [f"[{card.project or 'project'}]", f"Goal: {card.goal}"]
    for key in ("changes", "constraints", "acceptance"):
        items = getattr(card, key)
        if items:
            numbered = " ".join(f"({n}) {x}" for n, x in enumerate(items, 1))
            parts.append(f"{SECTION_TITLES[key]}: {numbered}")
    text = clean_command(" ".join(parts))[:MAX_PROMPT]
    if card.input:              # capped when it was attached, so the rules after it are never cut off
        cut = f" [its first {card.input_cut} characters were cut; they are in that session]" if card.input_cut else ""
        text += f" Result of the earlier step ({card.input_from}){cut}: {card.input}"
    if card.owner:              # an agent's step: the worker answers with a report in the agents' format
        text += " " + REPORT_INSTRUCTION
    if card.rules:
        text += f" Rules: {card.rules}"
    return text


def edit(card: Card, fields: dict) -> list[str]:
    """Applies edited sections (goal: text, the others: lists of lines). Returns what was rejected."""
    problems = []
    for key, value in fields.items():
        if key == "goal" and isinstance(value, str):
            card.goal = one(value)
        elif key in SECTIONS and isinstance(value, list) and all(isinstance(x, str) for x in value):
            card.__dict__[key] = [one(x) for x in value if one(x)][:MAX_ITEMS]
        else:
            problems.append(key)
    unapprove(card)
    return problems


def unapprove(card: Card):
    """An edit or a new target takes an approval back (a card that is already on its way is left alone)."""
    if card.state not in IN_FLIGHT and card.state != DELIVERED:
        card.approved = ""
        check(card)


def find_prompt(card: Card, turns: list) -> tuple[int | None, bool]:
    """Where the session recorded this card's prompt: (index in turns, ambiguous). Only a prompt with the
    sent text that wasn't in the record before sending counts; two such prompts (a retry, say) are
    ambiguous and resolve nothing."""
    want = " ".join((card.sent_text or "").split())
    if not want:
        return None, False
    before = set(card.sent_before)
    hits = [i for i, (ts, role, text) in enumerate(turns)
            if role == "user" and ts >= card.sent_floor - 1 and ts not in before and " ".join(text.split()) == want]
    if len(hits) > 1:
        return None, True
    return (hits[0] if hits else None), False


def chain_revision(cards: list[Card]) -> str:
    """What a chain's approval covers, as one hash: every step's text, what it waits for, the rules
    line and the exact session it goes to. Answers attached later are not part of it."""
    parts = []
    for c in sorted(cards, key=lambda c: c.step):
        t = c.target
        who = f"{t.sid}|{t.pid}|{t.tty}|{t.agent}|{t.root}" if t else ""
        parts.append("\x1f".join([str(c.step), c.after, c.agent, c.goal, "\x1e".join(c.changes),
                                   "\x1e".join(c.constraints), "\x1e".join(c.acceptance), c.rules, who]))
    return hashlib.sha256("\x1d".join(parts).encode()).hexdigest()[:16]


def attach(card: Card, answer: str, source: str):
    """Attaches an earlier step's answer: one line, nothing that could press keys, capped. A long answer
    keeps its end: a session narrates first and gives its report or plan last."""
    text = clean_command(answer)
    card.input, card.input_cut = text[-MAX_INPUT:], max(0, len(text) - MAX_INPUT)
    card.input_from = source
    card.approved = ""


def check(card: Card):
    """Sets a card that isn't on its way to WAITING, NEEDS_INPUT or AWAITING, with what is missing."""
    if card.state in IN_FLIGHT or card.state == DELIVERED:
        return
    if card.after and not card.input:          # every path that could make it approvable passes here
        card.set_state(WAITING, card.note if card.state == WAITING and card.note else
                       f"Step {card.step} is sent after step {card.step - 1} has answered: its answer is attached here.")
        return
    if not card.goal:
        card.set_state(NEEDS_INPUT, "Write the goal.")
    elif not card.root:
        card.set_state(NEEDS_INPUT, f"Choose the project for “{card.project or card.source}”.")
    elif not card.target:
        card.set_state(NEEDS_INPUT, card.note if card.state == NEEDS_INPUT and card.note else "Choose a session.")
    elif card.target_lost and not card.sent_text:     # a typed card keeps its session and its retry
        card.set_state(NEEDS_INPUT, card.target_lost)
    else:
        if card.sent_text and is_background(card.target):
            note = ("This card ran in the background before, and may have changed the project already. Check it, "
                    "then run it again with Retry.")
        elif card.sent_text:
            note = ("This card was typed into its session before. Check the session (/focus), then send it "
                    "again with Retry.")
        elif is_background(card.target):
            note = (f"No window: terminALL starts {AGENT_LABEL.get(card.target.agent, card.target.agent)} in the "
                    f"background in {card.project or 'the project'} with this prompt. Its progress, and every command "
                    "or file change it asks to make, show here for you to allow or deny; it ends by itself when done.")
        elif card.target.linked:
            note = ""
        elif card.target.agent == "codex":
            note = ("This Codex window isn't linked to its history yet. terminALL looks for the prompt in its record "
                    "after sending; if it can't link the window, delivery stays unconfirmed.")
        else:
            note = "This session has no transcript yet; terminALL looks for the prompt in it after sending."
        card.set_state(AWAITING, note)


# ---------------------------------------------------------------------------- routing
def eligible(s: Session) -> bool:
    """A session terminALL can send to: an open Claude Code or Codex session in a known terminal."""
    return s.live and s.agent in ("claude", "codex") and s.tty not in ("", "-")


def projects(store: Store, background: tuple[str, ...] = ()) -> list[Project]:
    """The repositories the open sessions and terminals work in, with the sessions that can take a task.
    background: the agents that can run without a window (offered in every project). Call with the store
    lock held."""
    roots: dict[str, Project] = {}

    def project(folder: str) -> Project | None:
        if not folder or not store.folder_exists(folder):  # a folder that no longer exists isn't a project
            return None
        root = store.git_root(folder) or folder.rstrip("/")
        return roots.setdefault(root, Project(os.path.basename(root) or root, root))

    for s in store.all_sessions():                  # closed ones too: their projects are known, just not sendable
        p = project(s.cwd)
        if p and eligible(s):
            p.sessions.append(Target(s.sid, s.name, s.agent, s.pid, s.tty, p.root, linked=s.main is not None))
    for t in store.terms:
        project(t["cwd"])
    for root in store.repo_candidates():
        project(root)
    # a session started in a parent folder (~/code, say) can work on a project below it: offered, never chosen
    every = [t for p in roots.values() for t in p.sessions]
    for p in roots.values():
        p.nearby = [t for t in every if t.root != p.root and p.root.startswith(t.root.rstrip("/") + "/")]
        p.background = [background_target(agent, p.root) for agent in background]
    return sorted(roots.values(), key=lambda p: p.name.casefold())


def _key(name: str) -> str:
    return "".join(ch for ch in name.casefold() if ch.isalnum())


def route(card: Card, known: list[Project]):
    """Finds the card's project and session. Several of either, or none, leave a choice to the user."""
    matches = [p for p in known if _key(p.name) == _key(card.project)] if card.project else []
    if len(matches) != 1:
        card.root, card.target, card.choices, card.target_lost = "", None, [], ""
        card.projects = list(matches or known)
        what = "Several projects are" if matches else "No open project is"
        card.set_state(NEEDS_INPUT, f"{what} called “{card.project or '?'}” — choose one.")
        return
    place(card, matches[0])


def fits(card: Card, t: Target) -> bool:
    """Whether a session can take the card: of the agent it names, if it does, and, for an agent's step,
    the slot's own session or none of the other slots' (placing, refreshing and choosing all ask this)."""
    return ((not card.agent or t.agent == card.agent) and (not card.only or t.sid in card.only)
            and t.sid not in card.avoid)


def sessions_for(card: Card, p: Project) -> list[Target]:
    """The sessions in a project that can take the card: of the agent the request named, if it did."""
    return [t for t in p.sessions if fits(card, t)]


def background_for(card: Card, p: Project) -> list[Target]:
    """The background runs the card can go to: of the agent it named, else Claude Code first."""
    return [t for t in p.background if fits(card, t)]


def default_target(card: Card, p: Project) -> Target | None:
    """What routing picks by itself: the project's only open session, or, with none open, a background
    run (nothing is started before the card is approved). Several open sessions are the user's choice."""
    own = sessions_for(card, p)
    if len(own) == 1:
        return own[0]
    if not own:
        runs = background_for(card, p)
        return runs[0] if runs else None
    return None


def place(card: Card, p: Project):
    card.project, card.root, card.projects = p.name, p.root, []
    own = sessions_for(card, p)
    runs = background_for(card, p)
    card.choices = own + runs
    card.target = default_target(card, p)
    card.target_lost = ""
    card.approved = ""
    who = AGENT_LABEL.get(card.agent, "Claude Code or Codex")
    nearby = [t for t in p.nearby if fits(card, t)]
    if not own and nearby:
        card.choices = nearby + runs
    if card.target is not None:
        card.state = NEEDS_INPUT
        check(card)
    elif not own and nearby:
        card.choices = nearby
        card.set_state(NEEDS_INPUT, f"No {who} session is open in {p.name} itself. "
                                    f"{'A session' if len(nearby) == 1 else 'Sessions'} working in a folder above it "
                                    f"can take it — choose one if it should do this.")
    elif not own:
        card.set_state(NEEDS_INPUT, f"No {who} session is open in {p.name}. Open one "
                                    f"(/create claude-session {p.root}, or start codex there), then choose it.")
    else:
        card.set_state(NEEDS_INPUT, f"{len(own)} {who} sessions are open in {p.name} — choose one.")


def refresh_choices(card: Card, known: list[Project]):
    """Rebuilds a card's session list from the open sessions (one opened or closed; none when its project
    is gone) and checks that its chosen session is still the same one. A chosen session is never swapped
    for another: one that closed or changed stays on the card, marked unavailable, until the user picks
    a session. A card that never had one gets its project's only session, as routing would have chosen."""
    if card.state in IN_FLIGHT or card.state == DELIVERED:
        return
    p = next((x for x in known if x.root == card.root), None) if card.root else None
    own = sessions_for(card, p) if p else []
    nearby = [t for t in p.nearby if fits(card, t)] if p else []
    runs = background_for(card, p) if p else []
    card.choices = (own or nearby) + runs
    own = own + runs                   # a background run is the project's own, like an open session
    t = card.target
    if t is None:
        if p and card.state in (NEEDS_INPUT, WAITING) and default_target(card, p) is not None:
            place(card, p)
        return
    typed = bool(card.sent_text)       # its delivery or retry is about this session: shown, never re-checked
    same = next((x for x in own + nearby if identity(x) == identity(t)), None)
    if same:
        if same not in card.choices:   # a session above the project, chosen before one opened in it, stays
            card.choices = card.choices + [same]
        was_lost = card.target_lost
        card.target, card.target_lost = same, ""      # its name or history link may have changed meanwhile
        if was_lost and not typed:
            check(card)
        return
    if card.target_lost:
        return
    if any(x.sid == t.sid for x in own + nearby):
        card.target_lost = (f"{t.name} is no longer the session this card was set to (it restarted, or moved "
                            "to another folder) — choose a session.")
    elif not p:
        card.target_lost = f"{t.name} is no longer open in {card.project or 'this project'} — choose a session."
    else:
        card.target_lost = f"{t.name} has closed — choose another session."
    if not typed:
        card.approved = ""
        check(card)
