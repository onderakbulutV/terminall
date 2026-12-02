"""The library: named prompts (for Claude Code and Codex sessions), commands (for terminals) and chain
templates (for General Agent Chat), with {{parameters}}, kept in ~/.config/terminall/library.json. No
UI code and no side effects on terminals: using a prompt or command only fills the message field,
where the usual two Enters send it; launching a chain only makes fresh, unapproved task cards.

A chain template holds its steps only: the text of each, which agent it is for (claude, codex or any)
and which earlier step's answer it needs. Never approvals, sessions or answers.

A parameter is {{name}} or {{name:default}}. Filled-in values are single lines, like everything the
message field sends."""
from __future__ import annotations

import itertools
import json
import os
import re
import tempfile
from dataclasses import asdict, dataclass, field

from .messaging import clean_command

KINDS = ("prompt", "command", "chain")
AGENTS = ("claude", "codex", "any")
MAX_STEPS = 8
MAX_STEP = 600            # characters in a chain step: it becomes its card's goal
PARAM = re.compile(r"\{\{\s*([A-Za-z_][\w-]{0,30})\s*(?::([^{}]*))?\}\}")
MAX_ENTRIES = 500
MAX_NAME = 80
MAX_TEXT = 6000
MAX_DESCRIPTION = 300

_ids = itertools.count(1)

STARTERS = [
    ("Review the uncommitted changes", "prompt",
     "Review the uncommitted changes in this repository. List bugs and risky spots first, then smaller issues. "
     "Don't change any files.", "A read-only review"),
    ("Run the tests and fix failures", "prompt",
     "Run {{command:the test suite}} and fix what fails. Keep the fixes small and explain each one.", ""),
    ("Explain a part of the code", "prompt",
     "Explain how {{topic}} works in this repository, pointing to the files and functions involved.", ""),
    ("Write a commit message", "prompt",
     "Write a one-sentence commit message for the staged changes. Don't commit.", ""),
    ("git status", "command", "git status --short --branch", "Branch and changed files"),
    ("Codex reviews → Claude implements → Codex verifies", "chain", "", "A review, its implementation and a check"),
    ("Recent commits", "command", "git log --oneline -{{count:10}}", ""),
]


@dataclass
class Entry:
    id: str
    name: str
    kind: str                     # prompt | command
    text: str
    description: str = ""
    tags: list[str] = field(default_factory=list)
    steps: list[dict] = field(default_factory=list)   # chains: [{agent, text, after}]

    @property
    def params(self) -> list[tuple[str, str | None]]:
        if self.kind == "chain":
            seen, out = set(), []
            for s in self.steps:
                for p in params(s["text"]):
                    if p[0] not in seen:
                        seen.add(p[0])
                        out.append(p)
            return out
        return params(self.text)


REVIEW_CHAIN = [
    {"agent": "codex", "after": -1, "text": "Review {{area:the uncommitted changes}} in this repository and list "
     "concrete improvements, most important first. Don't change any files."},
    {"agent": "claude", "after": 0, "text": "Implement the improvements in the review attached below, one at a time, "
     "and run the tests."},
    {"agent": "codex", "after": 1, "text": "Check the changes described in the answer attached below against this "
     "repository: say what was done, what is missing and any new problems. Don't change any files."},
]


def check_steps(raw, name: str) -> tuple[list[dict] | None, str]:
    if not isinstance(raw, list) or not 2 <= len(raw) <= MAX_STEPS:
        return None, f"“{name}”: a chain needs 2 to {MAX_STEPS} steps"
    steps = []
    for i, s in enumerate(raw):
        if not isinstance(s, dict):
            return None, f"“{name}”: step {i + 1} isn't a step"
        text = clean_command(str(s.get("text") or ""))
        if not text or len(text) > MAX_STEP:
            return None, f"“{name}”: step {i + 1} needs text (at most {MAX_STEP} characters)"
        agent = s.get("agent") if s.get("agent") in AGENTS else "any"
        after = s.get("after", i - 1)
        if not isinstance(after, int) or isinstance(after, bool) or not -1 <= after < i:
            after = i - 1                             # a step waits for an earlier one, or for none
        steps.append({"agent": agent, "text": text, "after": after})
    return steps, ""


def chain_summary(steps: list[dict]) -> str:
    label = {"claude": "Claude", "codex": "Codex", "any": "Any agent"}
    return " → ".join(f"{label[s['agent']]}: {clean_command(s['text'])[:60]}" for s in steps)


def params(text: str) -> list[tuple[str, str | None]]:
    """(name, default or None) of each parameter, in order of first use."""
    seen, out = set(), []
    for m in PARAM.finditer(text):
        if m.group(1) not in seen:
            seen.add(m.group(1))
            out.append((m.group(1), m.group(2).strip() if m.group(2) is not None else None))
    return out


def render(text: str, values: dict) -> tuple[str, list[str]]:
    """The entry's text with its parameters filled in, as the single line that would be sent, and the
    names of the parameters that still need a value."""
    values = {k: clean_command(v) for k, v in (values or {}).items() if isinstance(k, str) and isinstance(v, str)}
    missing = []

    def fill(m):
        name, default = m.group(1), m.group(2)
        value = values.get(name, "")
        if value:
            return value
        if default is not None and default.strip():
            return default.strip()
        if name not in missing:
            missing.append(name)
        return m.group(0)

    return clean_command(PARAM.sub(fill, text)), missing


def check(data) -> tuple[Entry | None, str]:
    """An Entry from what the page or the file sent, or the reason it can't be one."""
    if not isinstance(data, dict):
        return None, "not an entry"
    name = clean_command(str(data.get("name") or ""))[:MAX_NAME]
    kind = data.get("kind")
    text = str(data.get("text") or "").strip()
    if not name:
        return None, "it needs a name"
    if kind not in KINDS:
        return None, f"“{name}”: kind must be prompt or command"
    steps = []
    if kind == "chain":
        steps, why = check_steps(data.get("steps"), name)
        if steps is None:
            return None, why
        text = chain_summary(steps)
    if not text:
        return None, f"“{name}”: it needs some text"
    if len(text) > MAX_TEXT:
        return None, f"“{name}”: the text is longer than {MAX_TEXT} characters"
    tags = [clean_command(t)[:30] for t in data.get("tags") or [] if isinstance(t, str) and clean_command(t)][:10]
    entry_id = data.get("id") if isinstance(data.get("id"), str) and re.fullmatch(r"[\w-]{1,40}", data["id"]) else ""
    return Entry(entry_id or f"e{next(_ids)}", name, kind, text,
                 clean_command(str(data.get("description") or ""))[:MAX_DESCRIPTION], tags, steps), ""


class Library:
    """Entries in memory, saved to `path` after every change (None: never saved — the demo and tests)."""

    def __init__(self, path: str | None):
        self.path = path
        self.entries: list[Entry] = []
        self.problems: list[str] = []
        self.load()

    def load(self):
        self.entries, self.problems = [], []
        raw = None
        if self.path and os.path.exists(self.path):
            try:
                with open(self.path, encoding="utf-8") as fh:
                    raw = json.load(fh)
            except (OSError, ValueError) as e:
                self.problems.append(f"library: couldn't read the file ({type(e).__name__}) — starting with the examples")
        if raw is None:
            raw = {"entries": [dict(name=n, kind=k, text=t, description=d, steps=REVIEW_CHAIN if k == "chain" else [])
                               for n, k, t, d in STARTERS]}
        items = raw.get("entries") if isinstance(raw, dict) else None
        if not isinstance(items, list):
            self.problems.append("library: no entry list in the file — starting empty")
            items = []
        ids = set()
        for item in items[:MAX_ENTRIES]:
            entry, why = check(item)
            if not entry:
                self.problems.append(f"library: skipped an entry — {why}")
                continue
            if entry.id in ids:
                entry.id = f"e{next(_ids)}"
            ids.add(entry.id)
            self.entries.append(entry)

    def save(self) -> str:
        """Writes the file atomically; returns an error message or ""."""
        if not self.path:
            return ""
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(self.path), prefix=".library-", suffix=".json")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump({"version": 1, "entries": [asdict(e) for e in self.entries]}, fh, ensure_ascii=False, indent=2)
            os.replace(tmp, self.path)
        except OSError as e:
            return f"Couldn't save the library: {e.strerror or e}"
        return ""

    def find(self, entry_id: str) -> Entry | None:
        return next((e for e in self.entries if e.id == entry_id), None)

    def put(self, data) -> tuple[Entry | None, str]:
        """Adds an entry, or replaces the one with the same id."""
        entry, why = check(data)
        if not entry:
            return None, why
        old = self.find(entry.id) if isinstance(data, dict) and data.get("id") else None
        if old:
            self.entries[self.entries.index(old)] = entry
        elif len(self.entries) >= MAX_ENTRIES:
            return None, f"The library holds at most {MAX_ENTRIES} entries."
        else:
            entry.id = f"e{next(_ids)}"
            while self.find(entry.id):
                entry.id = f"e{next(_ids)}"
            self.entries.append(entry)
        return entry, self.save()

    def delete(self, entry_id: str) -> str:
        entry = self.find(entry_id)
        if not entry:
            return "No such entry."
        self.entries.remove(entry)
        return self.save()

    def view(self) -> list[dict]:
        return [{"id": e.id, "name": e.name, "kind": e.kind, "text": e.text, "description": e.description,
                 "tags": e.tags, "params": [{"name": n, "default": d} for n, d in e.params], "steps": e.steps}
                for e in self.entries]

    def chain_steps(self, entry_id: str, values: dict) -> tuple[list[dict] | None, list[str], str]:
        """A chain template's steps with its parameters filled in: (steps, missing parameters, error)."""
        e = self.find(entry_id)
        if not e or e.kind != "chain":
            return None, [], "No such chain."
        steps, missing = [], []
        for s in e.steps:
            text, need = render(s["text"], values)
            missing += [n for n in need if n not in missing]
            steps.append({**s, "text": text})
        return steps, missing, ""
