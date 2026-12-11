"""Create a new Git worktree (a second checkout of a repository) for a fresh session.

Three steps, all without UI:

- `preview(folder)` is read-only. It finds the checkout that contains `folder`, pins the base to that
  checkout's current HEAD commit, and suggests a new branch and a sibling destination folder.
- `validate(source, branch, destination)` checks the new branch name and destination before anything is
  written.
- `create(source, base, branch, destination)` validates again and runs
  `git worktree add -b <branch> <destination> <base>` with a time limit. It then reads Git's worktree list to
  say whether the checkout was created, was rejected, or is in an unknown state. Nothing is ever removed: a
  partial checkout stays where it is for the user to look at.

Every result is a plain dict that can go straight to the page. Messages are plain English; Git's own error text
is kept apart, in "detail".
"""
from __future__ import annotations

import os
import re
import signal
import subprocess
from dataclasses import dataclass

READ_TIMEOUT = 10          # seconds for each read-only git query
CREATE_TIMEOUT = 120       # seconds for `git worktree add`, which checks out every file
_HEX = re.compile(r"[0-9a-f]{40}([0-9a-f]{24})?")
# Variables that would point git at a different repository than the one named with -C.
_REPO_ENV = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
             "GIT_NAMESPACE", "GIT_PREFIX")


@dataclass
class Ran:
    code: int
    out: str
    err: str


def run(args: list[str], cwd: str, timeout: float, write: bool = False) -> Ran:
    """Run `git -C cwd <args>` as an argument vector, with no prompts. Raises subprocess.TimeoutExpired once
    `timeout` passes, after killing git and anything it started (hooks, filters). Tests replace this."""
    env = {k: v for k, v in os.environ.items() if k not in _REPO_ENV}
    env["GIT_TERMINAL_PROMPT"] = "0"
    if not write:
        env["GIT_OPTIONAL_LOCKS"] = "0"
    p = subprocess.Popen(["git", "-C", cwd, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, env=env, start_new_session=True)
    try:
        out, err = p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.communicate()
        raise
    return Ran(p.returncode, out, err)


def _git(cwd: str, *args: str) -> Ran:
    """A read-only query; a failure to start or a timeout reads as an error (code -1)."""
    try:
        return run(list(args), cwd, READ_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired) as e:
        return Ran(-1, "", str(e))


def _first_line(err: str) -> str:
    for line in err.splitlines():
        line = line.strip()
        if line:
            return re.sub(r"^(fatal|error):\s*", "", line)
    return ""


def _canonical(path: str) -> str:
    return os.path.realpath(path)


def _toplevel(folder: str) -> str | None:
    r = _git(folder, "rev-parse", "--show-toplevel")
    top = r.out.strip()
    return _canonical(top) if r.code == 0 and top else None


# ---------------------------------------------------------------------------------------------------- preview

def preview(folder: str) -> dict:
    """What a new worktree made from the checkout around `folder` would start from. Writes nothing.

    {"ok": True, "source", "repo", "base", "short", "subject", "branch" (None when detached), "detached",
     "suggestedBranch", "suggestedDestination"}  or  {"ok": False, "error"}.
    """
    folder = os.path.expanduser(folder or "")
    if not folder or not os.path.isdir(folder):
        return {"ok": False, "error": "This folder no longer exists."}
    source = _toplevel(folder)
    if not source:
        return {"ok": False, "error": "This folder isn't inside a Git repository, so a worktree can't be made from it."}
    head = _git(source, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
    base = head.out.strip()
    if head.code != 0 or not _HEX.fullmatch(base):
        return {"ok": False, "error": "This repository has no commits yet. Make a first commit, then try again."}
    sym = _git(source, "symbolic-ref", "--quiet", "--short", "HEAD")
    branch = sym.out.strip() if sym.code == 0 and sym.out.strip() else None
    subject = _git(source, "log", "-1", "--format=%s", base).out.strip()
    suggested = _suggest_branch(source)
    return {"ok": True, "source": source, "repo": os.path.basename(source), "base": base, "short": base[:7],
            "subject": subject, "branch": branch, "detached": branch is None, "suggestedBranch": suggested,
            "suggestedDestination": suggest_destination(source, suggested)}


def suggest_destination(source: str, branch: str) -> str:
    """A sibling of the source checkout named after the repository and the branch: ~/code/app → ~/code/app-<branch>."""
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", branch).strip("-.") or "worktree"
    return os.path.join(os.path.dirname(source), f"{os.path.basename(source)}-{slug}")


def _suggest_branch(source: str) -> str:
    for n in range(1, 100):
        name = f"worktree-{n}"
        if not _branch_exists(source, name) and not os.path.lexists(suggest_destination(source, name)):
            return name
    return "worktree"


def _branch_exists(source: str, name: str) -> bool | None:
    """True or False, or None when git couldn't answer."""
    r = _git(source, "show-ref", "--verify", "--quiet", f"refs/heads/{name}")
    return True if r.code == 0 else False if r.code == 1 else None


# ------------------------------------------------------------------------------------------------- validation

def _worktrees(source: str) -> list[dict] | None:
    """Git's worktree list for the repository: [{"path", "head", "branch", "locked", "prunable"}], or None when
    it couldn't be read."""
    r = _git(source, "worktree", "list", "--porcelain")
    if r.code != 0:
        return None
    items, cur = [], None
    for line in r.out.splitlines():
        if line.startswith("worktree "):
            cur = {"path": _canonical(line[9:]), "head": None, "branch": None, "locked": False, "prunable": False}
            items.append(cur)
        elif cur is None:
            continue
        elif line.startswith("HEAD "):
            cur["head"] = line[5:]
        elif line.startswith("branch "):
            cur["branch"] = line[7:].removeprefix("refs/heads/")
        elif line == "locked" or line.startswith("locked "):
            cur["locked"] = True
        elif line == "prunable" or line.startswith("prunable "):
            cur["prunable"] = True
    return items


def _inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip("/") + "/")


def _check_branch(source: str, branch: str) -> str | None:
    if not branch:
        return "Enter a name for the new branch."
    if branch.startswith("-") or branch == "HEAD" or "@{" in branch:
        return "That isn't a valid branch name."
    r = _git(source, "check-ref-format", "--branch", branch)
    if r.code != 0 or r.out.strip() != branch:
        return "That isn't a valid branch name. Use letters, numbers, -, _, . and /, with no spaces."
    exists = _branch_exists(source, branch)
    if exists is None:
        return "Couldn't check whether that branch already exists. Try again."
    if exists:
        return f"A branch named {branch} already exists. Choose a new name."
    return None


def _check_destination(source: str, destination: str, listed: list[dict] | None) -> tuple[str | None, str]:
    """(an error or None, the destination's canonical path)."""
    if not destination:
        return "Choose a folder for the new checkout.", ""
    path = os.path.expanduser(destination)
    if not os.path.isabs(path):
        return "Enter the full path of the new folder.", path
    path = os.path.normpath(path)
    parent, name = os.path.dirname(path), os.path.basename(path)
    if not name:
        return "Enter the full path of the new folder.", path
    if os.path.lexists(path):
        return "Something already exists at this path. Choose a folder that doesn't exist yet.", path
    if not os.path.isdir(parent):
        return f"The folder it would go in, {parent}, doesn't exist.", path
    path = os.path.join(_canonical(parent), name)
    if os.path.lexists(path):
        return "Something already exists at this path. Choose a folder that doesn't exist yet.", path
    if _inside(path, source):
        return "This folder is inside the checkout you're starting from. Choose a folder outside it.", path
    if listed is None:
        return "Couldn't read this repository's list of worktrees. Try again.", path
    for w in listed:
        if w["path"] == path:
            return ("Git still has a worktree registered at this path. Run git worktree prune in the repository, "
                    "or choose another folder."), path
        if _inside(path, w["path"]):
            return "This folder is inside another checkout of this repository. Choose a folder outside it.", path
    other = _toplevel(_canonical(parent))
    if other:
        return f"This folder is inside another Git checkout ({other}). Choose a folder outside it.", path
    return None, path


def validate(source: str, branch: str, destination: str) -> dict:
    """Check a new branch and destination for the checkout at `source`. Writes nothing.

    {"ok", "errors": {"source"?, "branch"?, "destination"?: message}, "destination": canonical path}
    """
    branch = (branch or "").strip()
    src = _toplevel(source) if source and os.path.isdir(source) else None
    if not src or src != _canonical(source):
        return {"ok": False, "errors": {"source": "The checkout to start from is no longer a Git repository."},
                "destination": destination or ""}
    errors = {}
    if msg := _check_branch(src, branch):
        errors["branch"] = msg
    msg, path = _check_destination(src, (destination or "").strip(), _worktrees(src))
    if msg:
        errors["destination"] = msg
    return {"ok": not errors, "errors": errors, "destination": path}


# ---------------------------------------------------------------------------------------------------- create

def create(source: str, base: str, branch: str, destination: str, timeout: float = CREATE_TIMEOUT) -> dict:
    """Make the worktree: a new `branch` at commit `base`, checked out in `destination`.

    Always returns {"status", "message", "source", "base", "branch", "path"} plus:
    - "created": the checkout is listed by Git at `path`, on `branch`, at `base`.
    - "rejected": no checkout was made; "retry" is True. "errors" (per field, from validation) or "detail" (Git's
      text). "leftBranch" is True when Git kept the new branch, unused, at `base`; it isn't deleted.
    - "uncertain": Git didn't finish or its answer doesn't match what's on disk. "found" says what is there:
      {"listed", "exists", "branch", "head", "locked"}, and "retry" is False. Nothing is cleaned up.
    """
    branch = (branch or "").strip()
    result = {"source": source, "base": base, "branch": branch, "path": destination}

    def rejected(message: str, **extra) -> dict:
        return {**result, "status": "rejected", "message": message, "retry": True, **extra}

    if not isinstance(base, str) or not _HEX.fullmatch(base):
        return rejected("The starting commit is missing. Open the form again.")
    checked = validate(source, branch, destination)
    result["path"] = checked["destination"]
    if not checked["ok"]:
        return rejected(next(iter(checked["errors"].values())), errors=checked["errors"])
    source = result["source"] = _canonical(source)
    path = result["path"]
    if _git(source, "cat-file", "-e", f"{base}^{{commit}}").code != 0:
        return rejected("The starting commit is no longer in this repository. Open the form again.")

    try:
        ran = run(["worktree", "add", "-b", branch, path, base], source, timeout, write=True)
    except subprocess.TimeoutExpired:
        ran, why = None, f"Git didn't finish within {int(timeout)} seconds."
    except OSError as e:
        return rejected("Couldn't run git.", detail=str(e))
    else:
        why = "Git stopped with an error part way through."
    if ran is not None and ran.code == 0:
        return _inspect(result, confirmed=True, detail=_first_line(ran.err))
    detail = _first_line(ran.err) if ran is not None else ""
    made = _left_behind(source, path, branch, base, timed_out=ran is None)
    if made is not None:
        left = (f" Git left the new branch {branch} behind at the starting commit; delete it with "
                f"git branch -D {branch} or choose another name.") if made == "branch" else ""
        if ran is None:
            return rejected(why + " No checkout was created, so you can try again." + left, leftBranch=bool(left))
        return rejected("Git couldn't create the worktree: " + (detail or "it gave no reason.") + left,
                        detail=ran.err.strip(), leftBranch=bool(left))
    return _inspect(result, confirmed=False, why=why, detail=detail)


def _left_behind(source: str, path: str, branch: str, base: str, timed_out: bool) -> str | None:
    """After a failed `git worktree add`, what this request provably made: "nothing", "branch" (Git makes the
    branch before the checkout and keeps it when the checkout fails), or None when that can't be told."""
    listed = _worktrees(source)
    if listed is None or any(w["branch"] == branch for w in listed):
        return None
    exists = _branch_exists(source, branch)
    if exists is False:
        return "nothing"   # anything now at `path` belongs to someone else
    if exists is None or (timed_out and os.path.lexists(path)):
        return None
    tip = _git(source, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}^{{commit}}").out.strip()
    return "branch" if tip == base else None


def _inspect(result: dict, confirmed: bool, why: str = "", detail: str = "") -> dict:
    """Read what's on disk after `git worktree add` and say created or uncertain. `confirmed`: git exited 0."""
    source, path, branch, base = result["source"], result["path"], result["branch"], result["base"]
    listed = _worktrees(source)
    entry = next((w for w in listed or [] if w["path"] == path), None)
    found = {"listed": entry is not None if listed is not None else None, "exists": os.path.lexists(path),
             "branch": _branch_exists(source, branch), "head": entry["head"] if entry else None,
             "locked": entry["locked"] if entry else False}
    if entry and entry["branch"] == branch and entry["head"] == base and not entry["locked"] and found["exists"]:
        head = _git(path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}").out.strip()
        if head == base and _toplevel(path) == path:
            if confirmed:
                return {**result, "status": "created", "message": f"Created {path} on the new branch {branch}.",
                        "retry": False}
            # Git was cut off after the checkout was in place (a slow hook, say): looks complete, not confirmed.
            why += " The checkout looks complete, but Git didn't confirm it."
    if confirmed:
        why = "Git reported success, but the new checkout isn't where it should be."
    message = (f"{why} Nothing was removed. Check {path} and run git worktree list in {source} before trying "
               f"again; to start over, run git worktree remove --force \"{path}\" and git branch -D {branch}.")
    out = {**result, "status": "uncertain", "message": message, "found": found, "retry": False}
    if detail:
        out["detail"] = detail
    return out
