"""The library: named prompts (for Claude Code and Codex sessions) and commands (for terminals), with
{{parameters}}, kept in ~/.config/terminall/library.json. No UI code and no side effects on
terminals: using an entry only fills the message field, where the usual two Enters send it.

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

KINDS = ("prompt", "command")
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

    @property
    def params(self) -> list[tuple[str, str | None]]:
        return params(self.text)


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
    if not text:
        return None, f"“{name}”: it needs some text"
    if len(text) > MAX_TEXT:
        return None, f"“{name}”: the text is longer than {MAX_TEXT} characters"
    tags = [clean_command(t)[:30] for t in data.get("tags") or [] if isinstance(t, str) and clean_command(t)][:10]
    entry_id = data.get("id") if isinstance(data.get("id"), str) and re.fullmatch(r"[\w-]{1,40}", data["id"]) else ""
    return Entry(entry_id or f"e{next(_ids)}", name, kind, text,
                 clean_command(str(data.get("description") or ""))[:MAX_DESCRIPTION], tags), ""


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
            raw = {"entries": [dict(name=n, kind=k, text=t, description=d) for n, k, t, d in STARTERS]}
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
                 "tags": e.tags, "params": [{"name": n, "default": d} for n, d in e.params]} for e in self.entries]
