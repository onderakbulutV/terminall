"""Which files changed, for the git diff view: uncommitted changes in the selected row's repos plus
the files its session edited recently (committed ones show their last commit's change)."""
from __future__ import annotations

import os
import time
from dataclasses import dataclass

from . import config, git
from .store import Store

# Change kinds that decide how a file's diff is produced (see git.file_diff)
DIRTY, UNTRACKED, COMMITTED, NO_DIFF = "dirty", "untracked", "committed", "none"


@dataclass
class ChangedFile:
    root: str | None      # repo root, None when the file is outside git
    rel: str              # path relative to root (absolute when outside git)
    abs: str
    badge: str            # M A D R ?? ✓ · ⊘
    kind: str             # DIRTY | UNTRACKED | COMMITTED | NO_DIFF
    adds: str | None = None
    dels: str | None = None
    by: str = ""          # session that edited it
    old: str | None = None  # previous name of a renamed file

    @property
    def uncommitted(self) -> bool:
        return self.kind in (DIRTY, UNTRACKED)

    def diff(self) -> str:
        return git.file_diff(self.root, self.rel, self.kind) if self.kind != NO_DIFF else ""


def badge_for(xy: str) -> str:
    """Porcelain status letters -> the single badge shown in the tree."""
    if xy == "??":
        return "??"
    for ch in xy:
        if ch in "MADR":
            return ch
    return "M"


def scope_for(store: Store, key: str | None, all_repos: bool) -> tuple[str, set[str], list[tuple]]:
    """(label, repo roots, edits as (ts, path, tool, session name)) for the selected row or all sessions."""
    now = time.time()
    with store.lock:
        if all_repos:
            edits = [(ts, p, tool, s.name) for ts, p, tool, s in store.recent_edits(400)]
            return "all open sessions", set(store.repo_candidates()), edits
        t = store.find_terminal(key)
        if t:
            r = store.git_root(t["cwd"]) if t["cwd"] else None
            return f"⌨ {t['label']}", {r} if r else set(), []
        s = store.find_session(key)
        if not s:
            return "?", set(), []
        dirs = {s.cwd} if s.cwd else set()
        for tr in s.transcripts:
            dirs.update(d for d, ts in tr.dirs.items() if ts > now - config.TOUCHED_DIRS_WINDOW)
        edits = [(ts, p, tool, s.name) for ts, p, tool, ss in store.recent_edits(400) if ss.sid == s.sid]
        dirs.update(os.path.dirname(p) for _, p, _, _ in edits)
        roots = {r for r in (store.git_root(d) for d in dirs if d) if r}
        return s.name, roots, edits


def collect_changes(store: Store, roots: set[str], edits: list[tuple]) -> list[ChangedFile]:
    """Uncommitted changes in `roots` first, then edited files that are already committed or outside git."""
    items: list[ChangedFile] = []
    seen = set()
    for root in sorted(roots):
        for e in git.status_entries(root):
            ab = os.path.join(root, e["path"])
            seen.add(ab)
            b = badge_for(e["xy"])
            items.append(ChangedFile(root=root, rel=e["path"], abs=ab, badge=b,
                                     kind=UNTRACKED if b == "??" else DIRTY,
                                     adds=e["adds"], dels=e["dels"], old=e["old"]))
    edited_by = {p: who for ts, p, tool, who in sorted(edits)}
    for p, who in edited_by.items():
        if p in seen or p.startswith(config.SCRATCH_PREFIXES):
            continue
        root = store.git_root(os.path.dirname(p))
        if root and not os.path.exists(p):
            continue
        items.append(ChangedFile(root=root, rel=os.path.relpath(p, root) if root else p, abs=p,
                                 badge="✓" if root else "·", kind=COMMITTED if root else NO_DIFF, by=who))
        seen.add(p)
    for it in items:
        it.by = edited_by.get(it.abs, it.by)
    # committed files that git ignores have no history: show their contents instead
    by_root: dict[str, list[ChangedFile]] = {}
    for it in items:
        if it.kind == COMMITTED:
            by_root.setdefault(it.root, []).append(it)
    for root, its in by_root.items():
        ignored = git.ignored_paths(root, [it.rel for it in its])
        for it in its:
            if it.rel in ignored:
                it.badge, it.kind = "⊘", NO_DIFF
    return items
