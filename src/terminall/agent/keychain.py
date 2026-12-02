"""The user's API key in the macOS Keychain (login keychain), through the `security` tool.

The key goes to `security` on its standard input (its interactive mode), never on a command line,
so other processes can't read it from the process list. It is never written to the settings file,
shown back to the page, logged or put in a notice."""
from __future__ import annotations

import re
import subprocess
from typing import Callable

SERVICE = "terminALL Anthropic API key"
ACCOUNT = "terminall"
KEY_RE = re.compile(r"^[A-Za-z0-9_\-]{20,200}$")

Runner = Callable[[list[str], str | None], tuple[int, str]]


def _run(args: list[str], stdin: str | None) -> tuple[int, str]:
    try:
        r = subprocess.run(["/usr/bin/security", *args], input=stdin, capture_output=True, text=True, timeout=10)
    except Exception:
        return 1, ""
    return r.returncode, r.stdout


class Keychain:
    def __init__(self, service: str = SERVICE, account: str = ACCOUNT, run: Runner = _run):
        self.service, self.account, self.run = service, account, run

    def save(self, key: str) -> tuple[bool, str]:
        key = (key or "").strip()
        if not KEY_RE.match(key):
            return False, "That doesn't look like an API key (letters, digits, - and _ only)."
        code, _ = self.run(["-i"], f'add-generic-password -U -a "{self.account}" -s "{self.service}" -w {key}\n')
        return (code == 0, "" if code == 0 else "The Keychain refused to save the key.")

    def load(self) -> str | None:
        code, out = self.run(["find-generic-password", "-a", self.account, "-s", self.service, "-w"], None)
        key = out.strip()
        return key if code == 0 and KEY_RE.match(key) else None

    def has_key(self) -> bool:
        return self.load() is not None

    def delete(self) -> bool:
        code, _ = self.run(["-i"], f'delete-generic-password -a "{self.account}" -s "{self.service}"\n')
        return code == 0


class MemoryKeychain(Keychain):
    """For tests and the demo: never touches the real Keychain."""

    def __init__(self, key: str | None = None):
        super().__init__(run=lambda args, stdin: (1, ""))
        self.key = key

    def save(self, key: str) -> tuple[bool, str]:
        key = (key or "").strip()
        if not KEY_RE.match(key):
            return False, "That doesn't look like an API key (letters, digits, - and _ only)."
        self.key = key
        return True, ""

    def load(self) -> str | None:
        return self.key

    def delete(self) -> bool:
        self.key = None
        return True
