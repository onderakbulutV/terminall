"""Tab completion for the command field: command names, then folders for /create (no UI code).

Candidates are whole lines, so the field can simply be replaced by the chosen one. Folder names
are completed shell-style: spaces are escaped with a backslash so the command still parses."""
from __future__ import annotations

import os
import re

from .commands import COMMANDS

CREATE_RE = re.compile(r"^(/create\s+(?:terminal-session|claude-session)\s+)(.*)$", re.IGNORECASE)
MAX_CANDIDATES = 50


def complete(text: str, cwd: str) -> list[str]:
    """Every full line that `text` can be completed to (sorted; empty when there is nothing to add)."""
    if not text.startswith("/"):
        text = "/" + text
    m = CREATE_RE.match(text)
    if m:
        return _complete_folder(m.group(1), m.group(2), cwd)
    return [c for c in COMMANDS if c.lower().startswith(text.lower()) and c != text]


def common_prefix(candidates: list[str]) -> str:
    return os.path.commonprefix(candidates) if candidates else ""


def display_name(candidate: str) -> str:
    """What the suggestion list shows: the command, or just the folder's own name."""
    m = CREATE_RE.match(candidate)
    if not m or not m.group(2):
        return candidate
    return os.path.basename(m.group(2).replace("\\ ", " ").rstrip("/")) + "/"


def _complete_folder(head: str, arg: str, cwd: str) -> list[str]:
    if "--name" in arg or " -n " in f" {arg} ":
        return []                       # past the folder argument
    typed = arg.replace("\\ ", " ")
    base_typed, prefix = os.path.split(typed)
    base = os.path.expanduser(base_typed) if base_typed else ""
    search = base if os.path.isabs(base) else os.path.join(cwd, base)
    try:
        names = sorted(e.name for e in os.scandir(search)
                       if e.is_dir() and e.name.startswith(prefix) and (prefix.startswith(".") or not e.name.startswith(".")))
    except OSError:
        return []
    out = []
    for name in names[:MAX_CANDIDATES]:
        path = os.path.join(base_typed, name) if base_typed else name
        out.append(head + path.replace(" ", "\\ ") + "/")
    return out
