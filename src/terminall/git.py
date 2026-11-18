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
