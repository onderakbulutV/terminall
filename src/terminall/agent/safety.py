"""Auto mode's safety check: which of a background run's requests an agent in auto mode may allow by itself,
and which it leaves for you. No UI and no side effects: it only reads the request.

A request is left for you when it could do harm that is hard to undo or reaches beyond the project: deleting
files, discarding work or rewriting git history, pushing or publishing, acting on GitHub, running as another
user, acting on the system or on other processes, running a script straight from the internet, touching
secrets or your shell's setup, or writing outside the project. A tool the check doesn't know is left for you
too. Everything else (building, testing, reading, editing files inside the project) is allowed.

The check reads the command as text. It can't see inside a script the command runs, so it is a guard against
the usual ways to do damage, not a sandbox."""
from __future__ import annotations

import os
import re

# A command's text, and why it is left for you. Read case-sensitively (`git branch -D` is not `-d`), except SQL.
COMMAND_RULES = [(re.compile(p), why) for p, why in [
    (r"(^|[;&|(]\s*|\bxargs\s+(-\S+\s+)*)rm(\s|$)|\bgit\s+rm\b", "deletes files"),
    (r"\b(rmdir|shred|unlink|srm)\b", "deletes files"),
    (r"\bfind\b.*\s-delete\b", "deletes files"),
    (r"\bgit\s+clean\b.*\s-\S*f", "deletes files git doesn't track"),
    (r"\bgit\s+push\b", "pushes to a remote"),
    (r"\bgit\s+reset\b.*--hard", "discards uncommitted work"),
    (r"\bgit\s+(checkout|restore)\b.*(\s--(\s|$)|\s\.(\s|$)|\s-f\b|--force)", "discards uncommitted work"),
    (r"\bgit\s+branch\b.*\s-\S*D", "deletes a branch"),
    (r"\bgit\s+(rebase|filter-branch|filter-repo)\b|\bgit\s+commit\b.*--amend", "rewrites git history"),
    (r"\bgit\s+(stash\s+(drop|clear)|tag\s+-d|update-ref\s+-d|reflog\s+(expire|delete))\b", "throws away git data"),
    (r"\b(npm|pnpm|yarn|poetry|flit|cargo|gem|twine|docker)\s+(publish|upload|push)\b", "publishes a package"),
    (r"\bgh\s+(pr\s+(merge|close)|release\s+(create|delete|upload|edit)|repo\s+(create|delete|edit|rename)|"
     r"issue\s+(close|delete)|secret\b|api\b.*-X\s*(POST|PUT|PATCH|DELETE))", "changes something on GitHub"),
    (r"(^|[;&|(]\s*)(sudo|su|doas)\b", "runs as another user"),
    (r"\bchmod\s+(-\S*R|.*\b[0-7]?777\b)|\bchown\b", "changes permissions"),
    (r"(^|[;&|(]\s*)(shutdown|reboot|halt|launchctl|diskutil|mkfs\S*|dd|csrutil|spctl|systemsetup)\b", "acts on the system"),
    (r"(^|[;&|(]\s*)(kill|pkill|killall)\b", "stops other processes"),
    (r"\b(curl|wget)\b[^|;&]*\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b", "runs a script from the internet"),
    (r"(~|\$HOME)/\.(ssh|aws|gnupg|netrc|docker/config)|\bid_(rsa|ed25519|ecdsa)\b|\bsecurity\s+(find|dump|delete)-",
     "touches secrets"),
    (r"\bcrontab\b|(~|\$HOME)/\.(zshrc|zprofile|zshenv|bashrc|bash_profile|profile)\b", "changes your shell or schedule"),
    (r">>?\s*/(etc|usr|bin|sbin|System|Library|Applications)/", "writes outside the project"),
    (r"(?i)\b(drop\s+(table|database|schema)|truncate\s+table)\b", "deletes data"),
]]

COMMAND_KINDS = {"command", "Bash"}
FILE_KINDS = {"file change", "Edit", "MultiEdit", "Write", "NotebookEdit"}
# Tools that only read, look things up or keep the run's own notes: nothing for the check to stop
READ_ONLY = {"Read", "Glob", "Grep", "LS", "WebFetch", "WebSearch", "TodoWrite", "Task", "Agent", "NotebookRead",
             "BashOutput", "KillShell", "ExitPlanMode"}
SECRET_FILE = re.compile(r"(^|/)(\.env(\..*)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa)(\.pub)?|.*\.pem|.*\.key)$")


def check(kind: str, title: str, detail: str, root: str) -> str:
    """Why auto mode leaves this request for you, in a few words ("it pushes to a remote"), or "" when it may
    allow it. `root` is the project folder the run works in."""
    if kind in COMMAND_KINDS or (kind not in FILE_KINDS and kind not in READ_ONLY and detail.startswith("$ ")):
        return _command(_command_text(detail) or title)
    if kind in FILE_KINDS:
        return _files(_paths(kind, detail), root)
    if kind in READ_ONLY:
        return ""
    return f"it uses {kind or 'a tool'}, which auto mode can't check"


def _command_text(detail: str) -> str:
    """The command alone: without Claude's "# description" line or Codex's "Why: …" (words, not commands)."""
    lines = [x for x in detail.splitlines() if not x.startswith(("# ", "Why: "))]
    return "\n".join(lines).removeprefix("$ ").strip()


def _command(text: str) -> str:
    for rule, why in COMMAND_RULES:
        if rule.search(text):
            return "it " + why
    return ""


def _paths(kind: str, detail: str) -> list[str]:
    """The files a change touches: the first line of Claude's change, or Codex's list of paths."""
    first = (detail.splitlines() or [""])[0].removesuffix(" (whole file)").strip()
    if kind == "file change":
        return [p.strip() for p in first.split(",") if p.strip()]
    return [first] if first else []


def _files(paths: list[str], root: str) -> str:
    home = os.path.expanduser("~")
    base = os.path.realpath(root) if root else ""
    for path in paths:
        full = os.path.realpath(os.path.join(base or home, os.path.expanduser(path)))
        if base and os.path.commonpath([full, base]) != base:
            return "it changes a file outside the project"
        if "/.git/" in full + "/":
            return "it changes git's own files"
        if SECRET_FILE.search(full):
            return "it changes a file that may hold secrets"
    return ""
