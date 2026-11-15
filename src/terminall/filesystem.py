"""Finds files changed on disk under a folder (used for edits made through the shell)."""
from __future__ import annotations

import os

from .config import HOME


SKIP_DIRS = {"node_modules", "build", "Build", "DerivedData", "Pods", "dist", "target", "venv", ".venv",
             "__pycache__", "vendor", "Carthage", "out", "coverage", "tmp", "cache", "Cache"}

NOISE_EXT = (".log", ".db", ".db-journal", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".pyc", ".lock",
             ".tmp", ".swp", ".pid", ".sock")

def scan_mtimes(root: str, since: float, max_depth: int = 6, max_entries: int = 40000) -> dict[str, float]:
    """Files under root changed after `since` (hidden/build folders skipped)."""
    found: dict[str, float] = {}
    if not root or not os.path.isdir(root) or root.rstrip("/") == HOME:
        return found
    stack = [(root, 0)]
    seen = 0
    while stack and seen < max_entries:
        d, depth = stack.pop()
        try:
            it = os.scandir(d)
        except OSError:
            continue
        with it:
            for e in it:
                seen += 1
                n = e.name
                if n.startswith("."):
                    continue
                try:
                    if e.is_dir(follow_symlinks=False):
                        if depth < max_depth and n not in SKIP_DIRS and not n.endswith((".xcassets", ".app", ".xcarchive")):
                            stack.append((e.path, depth + 1))
                    elif e.is_file(follow_symlinks=False):
                        if n.endswith(NOISE_EXT):
                            continue
                        m = e.stat().st_mtime
                        if m >= since:
                            found[e.path] = m
                except OSError:
                    pass
    return found
