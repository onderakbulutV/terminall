"""Read-only git queries: repo roots, recent commits, working-tree status and per-file diffs."""
from __future__ import annotations

import os
import subprocess
import time

from .config import HOME


def find_root(d: str, cache: dict) -> str | None:
    """Nearest folder at or above `d` that contains .git, searching only inside the home folder.
    Every folder walked is cached with the answer."""
    chain = []
    while d and d.startswith(HOME + "/"):
        if d in cache:
            r = cache[d]
            break
        chain.append(d)
        if os.path.exists(os.path.join(d, ".git")):
            r = d
            break
        d = os.path.dirname(d)
    else:
        r = None
    for c in chain:
        cache[c] = r
    return r

def run_git(root: str, *args: str) -> str:
    env = dict(os.environ, GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0")
    try:
        return subprocess.run(["git", "-C", root, *args], capture_output=True, text=True,
                              timeout=4, env=env).stdout
    except Exception:
        return ""

def recent_commits(repos: dict, days: int = 7, per_repo: int = 15, limit: int = 60) -> list[dict]:
    """repos: root folder -> session name. Returns recent commits (all branches). Read-only."""
    out = []
    for root, owner in list(repos.items())[:25]:
        log = run_git(root, "log", "--branches", "--remotes", "--tags", "--date-order", f"-n{per_repo}", f"--since={days} days ago",
                   "--format=%H%x1f%ct%x1f%an%x1f%D%x1f%s%x1f%b%x1e")
        if not log.strip():
            continue
        unpushed = set()
        if run_git(root, "remote").strip():
            unpushed = set(run_git(root, "rev-list", "--branches", "--not", "--remotes", "-n", "300").split())
        for rec in log.split("\x1e"):
            f = rec.strip("\n").split("\x1f")
            if len(f) < 6:
                continue
            h, ct, an, refs, subj, body = f[:6]
            low = body.lower()
            tags = [r.strip()[5:] for r in refs.split(",") if r.strip().startswith("tag: ")]
            out.append(dict(hash=h, ts=int(ct or 0), author=an, tags=tags, subject=subj,
                            claude="co-authored-by: claude" in low or "generated with [claude code]" in low,
                            unpushed=h in unpushed, repo=os.path.basename(root), root=root, owner=owner))
    out.sort(key=lambda c: -c["ts"])
    return out[:limit]

def commits_between(root: str, since: float, until: float) -> list[dict]:
    """Commits on local branches made between two times, oldest first. Read-only."""
    fmt = lambda ts: time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(ts))
    log = run_git(root, "log", "--branches", "--reverse", f"--since={fmt(since)}", f"--until={fmt(until)}",
                  "--format=%H%x1f%ct%x1f%an%x1f%s%x1f%b%x1e")
    out = []
    for rec in log.split("\x1e"):
        f = rec.strip("\n").split("\x1f")
        if len(f) < 5:
            continue
        h, ct, an, subj, body = f[:5]
        low = body.lower()
        out.append(dict(hash=h, ts=int(ct or 0), author=an, subject=subj,
                        claude="co-authored-by: claude" in low or "generated with [claude code]" in low))
    return out

def status_entries(root: str, limit: int = 300) -> list[dict]:
    """Uncommitted changes: [{xy, path, old, adds, dels}] (path relative to the repo root)."""
    out = run_git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all")
    parts = out.split("\0")
    res, i = [], 0
    while i < len(parts) and len(res) < limit:
        e = parts[i]
        if len(e) < 4:
            i += 1
            continue
        xy, path = e[:2], e[3:]
        old = None
        if xy[0] in "RC" and i + 1 < len(parts):
            old = parts[i + 1]
            i += 2
        else:
            i += 1
        res.append(dict(xy=xy, path=path, old=old, adds=None, dels=None))
    nums = {}
    for ln in run_git(root, "diff", "HEAD", "--numstat", "-M").splitlines():
        f = ln.split("\t")
        if len(f) >= 3:
            nums[f[2].split(" => ")[-1].rstrip("}")] = (f[0], f[1])
    for r in res:
        a_d = nums.get(r["path"])
        if a_d:
            r["adds"], r["dels"] = a_d
        elif r["xy"] == "??":
            try:
                with open(os.path.join(root, r["path"]), "rb") as fh:
                    r["adds"], r["dels"] = str(fh.read(2_000_000).count(b"\n")), "0"
            except OSError:
                pass
    return res

def file_diff(root: str | None, rel: str, kind: str) -> str:
    """kind: dirty | untracked | committed"""
    if not root:
        return ""
    if kind == "untracked":
        return run_git(root, "diff", "--no-color", "--no-index", "--", "/dev/null", rel)
    if kind == "committed":
        return run_git(root, "log", "-1", "-p", "--no-color", "-M",
                    "--format=commit %h · %an · %ar%n    %s%n", "--", rel)
    return run_git(root, "diff", "HEAD", "--no-color", "-M", "--", rel)

def ignored_paths(root: str, rels: list[str]) -> set[str]:
    if not rels:
        return set()
    try:
        r = subprocess.run(["git", "-C", root, "check-ignore", "--stdin"], input="\n".join(rels),
                           capture_output=True, text=True, timeout=4, env=dict(os.environ, GIT_OPTIONAL_LOCKS="0"))
        return {ln.strip() for ln in r.stdout.splitlines() if ln.strip()}
    except Exception:
        return set()


# ---------------------------------------------------------------------------- what one background run changed
RUN_PATHS = 300       # uncommitted paths fingerprinted per snapshot (more: the snapshot says it is partial)
RUN_COMMITS = 30      # commits listed per run
RUN_FILES = 200       # files listed per run


def _git(root: str, *args: str, stdin: str | None = None) -> tuple[bool, str]:
    """A read-only git command: (whether it succeeded, its output). Bounded like run_git."""
    env = dict(os.environ, GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0")
    try:
        r = subprocess.run(["git", "-C", root, *args], capture_output=True, text=True, timeout=4, env=env,
                           input=stdin)
        return r.returncode == 0, r.stdout
    except Exception:
        return False, ""


def _porcelain(out: str) -> list[tuple[str, str, str | None]]:
    """`git status --porcelain=v1 -z` as (xy, path, old path of a rename or copy)."""
    parts, res, i = out.split("\0"), [], 0
    while i < len(parts):
        e = parts[i]
        if len(e) < 4:
            i += 1
            continue
        xy, path, old = e[:2], e[3:], None
        if xy[0] in "RC" and i + 1 < len(parts):
            old, i = parts[i + 1], i + 2
        else:
            i += 1
        res.append((xy, path, old))
    return res


def snapshot(root: str) -> dict | None:
    """The worktree as it stands, read-only: HEAD, its branch ("" when detached) and every uncommitted
    path with a fingerprint of its status, its content in the worktree and its staged content, so a file
    that was already modified and is changed again (or staged again) tells. None when `root` isn't in a
    git worktree (or git can't read it)."""
    ok, top = _git(root, "rev-parse", "--show-toplevel")
    if not ok or not top.strip():
        return None
    ok, status = _git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all")
    if not ok:
        return None
    head = _git(root, "rev-parse", "-q", "--verify", "HEAD")[1].strip()          # "" before the first commit
    branch = _git(root, "symbolic-ref", "-q", "--short", "HEAD")[1].strip()
    entries = _porcelain(status)
    partial = len(entries) > RUN_PATHS
    entries = entries[:RUN_PATHS]
    top = top.strip()
    present = [p for _, p, _ in entries if os.path.isfile(os.path.join(top, p))]
    hashes = {}
    if present:
        ok, out = _git(top, "hash-object", "--stdin-paths", stdin="\n".join(present) + "\n")
        if ok and len(out.split()) == len(present):
            hashes = dict(zip(present, out.split()))
        else:
            # git couldn't read the contents: size and modification time still tell most edits apart, but not
            # exactly, so the snapshot says it is partial
            partial = True
            for p in present:
                try:
                    st = os.stat(os.path.join(top, p))
                    hashes[p] = f"stat-{st.st_size}-{st.st_mtime_ns}"
                except OSError:
                    pass
    staged = _staged(top, head)
    if staged is None:
        partial, staged = True, {}               # the staged contents couldn't be read: changes to them may go unseen
    # status:worktree/staged[:old path] (run_changes reads the status and the old path from it)
    dirty = {p: f"{xy}:{hashes.get(p, '-')}/{staged.get(p, '-')}" + (f":{old}" if old else "")
             for xy, p, old in entries}
    return {"top": top, "head": head, "branch": branch, "dirty": dirty, "partial": partial}


def _staged(top: str, head: str) -> dict[str, str] | None:
    """The staged content (blob id) of every path whose staged version differs from HEAD (every staged
    path before the first commit). None when git couldn't tell."""
    if head:
        ok, out = _git(top, "diff-index", "--cached", "-z", "--no-renames", head)
        if not ok:
            return None
        parts, found = out.split("\0"), {}
        for meta, path in zip(parts[0::2], parts[1::2]):
            fields = meta.split()
            if len(fields) >= 4 and path:
                found[path] = fields[3]
        return found
    ok, out = _git(top, "ls-files", "--stage", "-z")
    if not ok:
        return None
    found = {}
    for entry in out.split("\0"):
        info, _, path = entry.partition("\t")
        fields = info.split()
        if len(fields) >= 2 and path:
            found[path] = fields[1]
    return found


_STATUS = {"A": "added", "M": "modified", "D": "deleted", "R": "renamed", "C": "copied", "T": "modified"}


def _dirty_status(sig: str | None) -> str:
    xy = (sig or "  ")[:2]
    if xy == "??":
        return "added"
    for ch in (xy[1], xy[0]):
        if ch in _STATUS:
            return _STATUS[ch]
    return "modified"


def run_changes(start: dict, end: dict) -> dict:
    """What changed in a worktree between two snapshots (snapshot()): the commits HEAD gained and every
    file that was committed, or changed uncommitted, in between, each listed once. `ambiguous` says why
    the commit comparison can't be read plainly (a branch switch, a reset or rebase); `partial` that a
    snapshot left uncommitted paths out."""
    top = end["top"]
    out = {"commits": [], "files": [], "moreCommits": 0, "moreFiles": 0, "ambiguous": "",
           "partial": bool(start.get("partial") or end.get("partial")),
           "startBranch": start.get("branch", ""), "endBranch": end.get("branch", ""),
           "startHead": start.get("head", "")[:12], "endHead": end.get("head", "")[:12]}
    a, b = start.get("head", ""), end.get("head", "")
    notes = []
    if out["startBranch"] != out["endBranch"]:
        notes.append(f"The branch changed during the run (from {out['startBranch'] or 'a detached HEAD'} to "
                     f"{out['endBranch'] or 'a detached HEAD'}).")
    files: dict[str, dict] = {}
    if b and a != b:
        if a and not _git(top, "merge-base", "--is-ancestor", a, b)[0]:
            notes.append("HEAD moved to a commit that doesn't contain the one it started at (a reset, rebase or "
                         "branch switch): the commits listed are those it ended on that the start didn't have.")
        ok, log = _git(top, "log", "--format=%h%x1f%s%x1e", f"-n{RUN_COMMITS + 1}", *([f"{a}..{b}"] if a else [b]))
        if ok:
            recs = [r.strip("\n").split("\x1f") for r in log.split("\x1e") if r.strip()]
            commits = [{"hash": r[0], "subject": r[1] if len(r) > 1 else ""} for r in recs]
            out["commits"], out["moreCommits"] = commits[:RUN_COMMITS], max(0, len(commits) - RUN_COMMITS)
        if a:
            ok, diff = _git(top, "diff", "--name-status", "-z", "-M", a, b)
            parts = diff.split("\0") if ok else []
            i = 0
            while i < len(parts):
                code = parts[i]
                if not code:
                    i += 1
                    continue
                if code[0] in "RC" and i + 2 < len(parts):
                    old, path, i = parts[i + 1], parts[i + 2], i + 3
                else:
                    old, path, i = None, parts[i + 1] if i + 1 < len(parts) else "", i + 2
                if path:
                    files[path] = {"path": path, "status": _STATUS.get(code[0], "modified"), "old": old,
                                   "committed": True, "uncommitted": False}
        else:                                       # the run made the first commit: all of it is new
            ok, listed = _git(top, "ls-tree", "-r", "--name-only", "-z", b)
            for path in (p for p in listed.split("\0") if p) if ok else []:
                files[path] = {"path": path, "status": "added", "old": None, "committed": True, "uncommitted": False}
    before, after = start.get("dirty", {}), end.get("dirty", {})
    for path in sorted(set(before) | set(after)):
        if before.get(path) == after.get(path):
            continue                                # as it was: not the run's
        if path in after:
            status = _dirty_status(after[path])
            old = after[path].split(":", 2)[2] if after[path].count(":") >= 2 else None
        elif path in files:
            continue                                # it was committed: listed above
        else:
            status, old = "reverted", None          # no longer modified, and not committed either
        entry = files.setdefault(path, {"path": path, "status": status, "old": old, "committed": False,
                                        "uncommitted": False})
        entry["uncommitted"] = True
        if not entry["committed"]:
            entry["status"], entry["old"] = status, old
    listed = sorted(files.values(), key=lambda f: f["path"])
    out["files"], out["moreFiles"] = listed[:RUN_FILES], max(0, len(listed) - RUN_FILES)
    out["ambiguous"] = " ".join(notes)
    return out
