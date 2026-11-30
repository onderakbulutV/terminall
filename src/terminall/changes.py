"""Which files changed, for the git diff view: uncommitted changes in the selected row's repos plus
the files its session edited recently (committed ones show their last commit's change)."""
from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass

from . import config, git
from .formatting import short_path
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


def grouped(files: list[ChangedFile]) -> list[tuple[str, list[tuple[str, list[ChangedFile]]]]]:
    """[(repo root, [(folder, files)])] in display order: repos with uncommitted changes first, files
    outside git (root "") last, folders and files by name."""
    groups: dict[str, list[ChangedFile]] = {}
    for f in files:
        groups.setdefault(f.root or "", []).append(f)

    def order(root: str):
        return root == "", -sum(1 for f in groups[root] if f.uncommitted), root

    out = []
    for root in sorted(groups, key=order):
        folders: dict[str, list[ChangedFile]] = {}
        for f in sorted(groups[root], key=lambda x: (os.path.dirname(x.rel), os.path.basename(x.rel))):
            folder = os.path.dirname(f.rel) if root else short_path(os.path.dirname(f.rel))
            folders.setdefault(folder, []).append(f)
        out.append((root, list(folders.items())))
    return out


# ---- diff and file text, as plain line records both interfaces draw from

# Kinds of diff line: file (diff --git / commit), meta (index, mode…), path (+++/---), hunk (@@),
# add, del, note ("\ No newline…"), ctx (unchanged line inside a hunk), plain (anything else)
_HUNK_RE = re.compile(r"^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@")
_META = ("index ", "new file", "deleted file", "similarity", "rename", "old mode", "new mode", "Binary")


def diff_lines(raw: str, max_lines: int = 4000) -> tuple[list[tuple[str, int | None, int | None, str]], int]:
    """(kind, old line number, new line number, text) per line of a unified diff, and how many lines
    were cut off after max_lines."""
    lines = raw.splitlines()
    out = []
    o = n = 0
    in_hunk = False
    for ln in lines[:max_lines]:
        old = new = None
        if ln.startswith(("diff --git", "commit ")):
            in_hunk, kind = False, "file"
        elif not in_hunk and (ln.startswith(_META) or ln.startswith("    ")):
            kind = "meta"
        elif ln.startswith(("+++", "---")):
            kind = "path"
        elif ln.startswith("@@"):
            m = _HUNK_RE.match(ln)
            if m:
                o, n = int(m.group(1)), int(m.group(2))
            in_hunk, kind = True, "hunk"
        elif in_hunk and ln.startswith("+"):
            kind, new = "add", n
            n += 1
        elif in_hunk and ln.startswith("-"):
            kind, old = "del", o
            o += 1
        elif in_hunk and ln.startswith("\\"):
            kind = "note"
        elif in_hunk:
            kind, old, new = "ctx", o, n
            o += 1
            n += 1
        else:
            kind = "plain"
        out.append((kind, old, new, ln))
    return out, max(0, len(lines) - max_lines)


def file_lines(path: str, max_lines: int = 400) -> tuple[list[str], int, str]:
    """A file's lines for files without a diff: (lines, lines cut off, problem). The problem is set,
    and the lines empty, when the file can't be read or is binary."""
    try:
        with open(path, "rb") as fh:
            data = fh.read(400_000)
    except OSError as e:
        return [], 0, f"could not read: {e.strerror or e}"
    if b"\0" in data[:4000]:
        return [], 0, "binary file — contents not shown"
    lines = data.decode("utf-8", "replace").splitlines()
    return lines[:max_lines], max(0, len(lines) - max_lines), ""
