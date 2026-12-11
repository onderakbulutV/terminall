"""Creating a Git worktree for a new session (terminall.worktrees), on throwaway repositories."""
from __future__ import annotations

import os
import subprocess

import pytest

from terminall import worktrees


def git(cwd, *args) -> str:
    return subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def source(tmp_path):
    """A repository in a folder whose name has a space, with two commits, on branch main, and uncommitted work:
    a modified file, a staged file and an untracked file. Its siblings land inside tmp_path."""
    root = tmp_path / "my project"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "config", "user.email", "test@example.com")
    git(root, "config", "user.name", "Test")
    git(root, "config", "commit.gpgsign", "false")
    (root / "app.py").write_text("a = 1\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "first")
    (root / "app.py").write_text("a = 2\n")
    git(root, "commit", "-q", "-am", "second")
    (root / "app.py").write_text("a = 3  # not committed\n")
    (root / "staged.py").write_text("s = 1\n")
    git(root, "add", "staged.py")
    (root / "notes.txt").write_text("untracked\n")
    return root


def state(root) -> dict:
    """Everything about a checkout that creating a worktree from it must leave alone."""
    return {"branch": git(root, "symbolic-ref", "--short", "HEAD"), "head": git(root, "rev-parse", "HEAD"),
            "status": git(root, "status", "--porcelain=v1"), "app": (root / "app.py").read_text(),
            "staged": git(root, "diff", "--cached", "--name-only"), "notes": (root / "notes.txt").read_text()}


def refs(root) -> str:
    return git(root, "for-each-ref", "--format=%(refname) %(objectname)")


# ---------------------------------------------------------------------------------------------------- preview

def test_preview_pins_the_head_commit_and_suggests_a_sibling_without_writing_anything(source):
    before, before_refs = state(source), refs(source)
    p = worktrees.preview(str(source / "."))
    assert p["ok"] is True
    assert p["source"] == os.path.realpath(source)
    assert p["base"] == git(source, "rev-parse", "HEAD") and len(p["base"]) == 40
    assert p["short"] == p["base"][:7] and p["subject"] == "second"
    assert p["branch"] == "main" and p["detached"] is False
    assert p["suggestedBranch"] == "worktree-1"
    assert p["suggestedDestination"] == os.path.join(os.path.dirname(p["source"]), "my project-worktree-1")
    assert not os.path.exists(p["suggestedDestination"])
    assert state(source) == before and refs(source) == before_refs
    assert git(source, "worktree", "list", "--porcelain").count("worktree ") == 1


def test_preview_from_a_subfolder_resolves_the_checkout_root(source):
    (source / "pkg").mkdir()
    assert worktrees.preview(str(source / "pkg"))["source"] == os.path.realpath(source)


def test_preview_shows_a_detached_head(source):
    git(source, "stash", "-q", "--include-untracked")
    first = git(source, "rev-parse", "HEAD~1")
    git(source, "checkout", "-q", "--detach", first)
    p = worktrees.preview(str(source))
    assert p["ok"] and p["detached"] is True and p["branch"] is None and p["base"] == first


def test_preview_skips_suggestions_that_are_already_taken(source):
    git(source, "branch", "worktree-1")
    (source.parent / "my project-worktree-2").mkdir()
    p = worktrees.preview(str(source))
    assert p["suggestedBranch"] == "worktree-3"
    assert p["suggestedDestination"].endswith("my project-worktree-3")


def test_preview_rejects_a_folder_outside_git(tmp_path):
    plain = tmp_path / "plain folder"
    plain.mkdir()
    p = worktrees.preview(str(plain))
    assert p == {"ok": False, "error": p["error"]} and "isn't inside a Git repository" in p["error"]


def test_preview_rejects_a_missing_folder(tmp_path):
    assert worktrees.preview(str(tmp_path / "gone"))["ok"] is False


def test_preview_rejects_a_repository_with_no_commits(tmp_path):
    empty = tmp_path / "empty"
    empty.mkdir()
    git(empty, "init", "-q", "-b", "main")
    p = worktrees.preview(str(empty))
    assert p["ok"] is False and "no commits" in p["error"]


def test_suggested_destination_turns_slashes_into_dashes():
    assert worktrees.suggest_destination("/code/app", "fix/login bug") == "/code/app-fix-login-bug"


# ------------------------------------------------------------------------------------------------- validation

def test_validate_accepts_a_fresh_branch_and_a_new_sibling_folder(source):
    dest = source.parent / "new checkout"
    v = worktrees.validate(str(source), "feature/x", str(dest))
    assert v == {"ok": True, "errors": {}, "destination": os.path.realpath(source.parent) + "/new checkout"}


@pytest.mark.parametrize("name", ["", "has space", "-x", "ends.lock", "a..b", "HEAD", "@{-1}", "x~1", "x:y"])
def test_validate_rejects_an_invalid_branch_name(source, name):
    v = worktrees.validate(str(source), name, str(source.parent / "dest"))
    assert v["ok"] is False and "branch" in v["errors"] and "destination" not in v["errors"]


def test_validate_rejects_an_existing_branch(source):
    git(source, "branch", "taken")
    v = worktrees.validate(str(source), "taken", str(source.parent / "dest"))
    assert "already exists" in v["errors"]["branch"]


def test_validate_rejects_an_existing_destination(source):
    (source.parent / "here").mkdir()
    (source.parent / "a file").write_text("x")
    for name in ("here", "a file"):
        v = worktrees.validate(str(source), "new", str(source.parent / name))
        assert "already exists" in v["errors"]["destination"]


def test_validate_rejects_a_destination_whose_parent_is_missing_or_that_is_relative(source):
    assert "doesn't exist" in worktrees.validate(str(source), "new", str(source.parent / "no" / "dest"))["errors"]["destination"]
    assert "full path" in worktrees.validate(str(source), "new", "relative/dest")["errors"]["destination"]
    assert worktrees.validate(str(source), "new", "")["errors"]["destination"]


def test_validate_rejects_a_destination_inside_the_source_checkout(source):
    v = worktrees.validate(str(source), "new", str(source / "nested"))
    assert "inside the checkout you're starting from" in v["errors"]["destination"]
    # The same folder reached through a symlink is still inside.
    (source.parent / "link").symlink_to(source)
    v = worktrees.validate(str(source), "new", str(source.parent / "link" / "nested"))
    assert "inside the checkout you're starting from" in v["errors"]["destination"]


def test_validate_rejects_a_destination_inside_another_worktree_or_another_repository(source, tmp_path):
    other_wt = source.parent / "second"
    git(source, "worktree", "add", "-q", "-b", "second", str(other_wt))
    v = worktrees.validate(str(source), "new", str(other_wt / "deeper"))
    assert "another checkout of this repository" in v["errors"]["destination"]
    other_repo = tmp_path / "other repo"
    other_repo.mkdir()
    git(other_repo, "init", "-q")
    v = worktrees.validate(str(source), "new", str(other_repo / "inside"))
    assert "another Git checkout" in v["errors"]["destination"]


def test_validate_rejects_a_path_git_still_has_registered(source):
    gone = source.parent / "gone"
    git(source, "worktree", "add", "-q", "-b", "gone", str(gone))
    subprocess.run(["rm", "-rf", str(gone)], check=True)
    v = worktrees.validate(str(source), "new", str(gone))
    assert "registered" in v["errors"]["destination"]


def test_validate_rejects_a_source_that_is_not_a_checkout_root(source, tmp_path):
    (source / "pkg").mkdir()
    assert "source" in worktrees.validate(str(source / "pkg"), "new", str(tmp_path / "d"))["errors"]
    assert "source" in worktrees.validate(str(tmp_path / "nowhere"), "new", str(tmp_path / "d"))["errors"]


# ---------------------------------------------------------------------------------------------------- create

def test_create_makes_the_branch_and_checkout_at_the_previewed_commit_and_leaves_the_source_alone(source):
    p = worktrees.preview(str(source))
    before = state(source)
    dest = source.parent / "my project feature"
    r = worktrees.create(p["source"], p["base"], "feature/one", str(dest))
    assert r["status"] == "created", r
    assert r["retry"] is False
    assert r["path"] == os.path.realpath(dest) and r["branch"] == "feature/one" and r["base"] == p["base"]
    assert git(dest, "rev-parse", "HEAD") == p["base"]
    assert git(dest, "symbolic-ref", "--short", "HEAD") == "feature/one"
    assert git(source, "rev-parse", "refs/heads/feature/one") == p["base"]
    assert (dest / "app.py").read_text() == "a = 2\n"
    assert git(dest, "status", "--porcelain=v1") == ""
    assert state(source) == before


def test_create_starts_at_the_pinned_commit_even_after_new_commits(source):
    p = worktrees.preview(str(source))
    git(source, "commit", "-q", "--allow-empty", "-m", "third")
    r = worktrees.create(p["source"], p["base"], "pinned", str(source.parent / "pinned"))
    assert r["status"] == "created"
    assert git(source.parent / "pinned", "rev-parse", "HEAD") == p["base"] != git(source, "rev-parse", "HEAD")


def test_create_rejects_what_validation_rejects_without_touching_git(source):
    p = worktrees.preview(str(source))
    git(source, "branch", "taken")
    before = refs(source)
    r = worktrees.create(p["source"], p["base"], "taken", str(source.parent / "d"))
    assert r["status"] == "rejected" and r["retry"] is True and "branch" in r["errors"]
    assert refs(source) == before and not (source.parent / "d").exists()


def test_create_rejects_a_bad_or_unknown_base(source):
    p = worktrees.preview(str(source))
    for base in ("", "HEAD", p["short"], "0" * 40):
        r = worktrees.create(p["source"], base, "b", str(source.parent / "d"))
        assert r["status"] == "rejected", base
    assert not (source.parent / "d").exists() and "refs/heads/b " not in refs(source)


def test_a_second_request_for_the_same_destination_is_rejected(source):
    p = worktrees.preview(str(source))
    dest = str(source.parent / "same")
    assert worktrees.create(p["source"], p["base"], "one", dest)["status"] == "created"
    r = worktrees.create(p["source"], p["base"], "two", dest)
    assert r["status"] == "rejected" and "already exists" in r["errors"]["destination"]
    assert "refs/heads/two " not in refs(source)
    assert git(dest, "symbolic-ref", "--short", "HEAD") == "one"


def test_git_refusing_a_destination_taken_after_validation_is_rejected(source, monkeypatch):
    """Two requests race past validation: Git's own check refuses the second, and the other folder is kept."""
    p = worktrees.preview(str(source))
    dest = source.parent / "raced"
    real = worktrees.run

    def other_request_wins(args, cwd, timeout, write=False):
        if args[:2] == ["worktree", "add"]:
            real(["worktree", "add", "-b", "winner", str(dest), p["base"]], cwd, timeout, write=True)
        return real(args, cwd, timeout, write)

    monkeypatch.setattr(worktrees, "run", other_request_wins)
    r = worktrees.create(p["source"], p["base"], "loser", str(dest))
    assert r["status"] == "rejected" and r["retry"] is True and "already exists" in r["detail"]
    assert git(dest, "symbolic-ref", "--short", "HEAD") == "winner"
    # Git keeps the branch it made before refusing the folder; it is reported, not deleted.
    assert r["leftBranch"] is True and "git branch -D loser" in r["message"]
    assert git(source, "rev-parse", "refs/heads/loser") == p["base"]


def test_a_timeout_after_git_made_the_checkout_is_uncertain_and_keeps_everything(source, monkeypatch):
    p = worktrees.preview(str(source))
    dest = source.parent / "slow"
    real = worktrees.run

    def finishes_then_times_out(args, cwd, timeout, write=False):
        out = real(args, cwd, timeout, write)
        if args[:2] == ["worktree", "add"]:
            raise subprocess.TimeoutExpired(["git", *args], timeout)
        return out

    monkeypatch.setattr(worktrees, "run", finishes_then_times_out)
    r = worktrees.create(p["source"], p["base"], "slow", str(dest), timeout=5)
    assert r["status"] == "uncertain" and r["retry"] is False
    assert r["found"]["listed"] is True and r["found"]["branch"] is True and r["found"]["head"] == p["base"]
    assert "didn't finish within 5 seconds" in r["message"] and "Nothing was removed" in r["message"]
    assert (dest / "app.py").exists()


def test_a_timeout_in_the_middle_of_the_checkout_is_uncertain_and_leaves_the_partial_checkout(source):
    """A real `git worktree add` cut off while it writes files: Git is stopped, and what it made stays."""
    git(source, "config", "filter.slow.smudge", "sleep 30; cat")
    git(source, "config", "filter.slow.clean", "cat")
    (source / ".gitattributes").write_text("*.txt filter=slow\n")
    (source / "big.txt").write_text("data\n")
    git(source, "add", ".gitattributes", "big.txt")
    git(source, "commit", "-q", "-m", "slow file")
    p = worktrees.preview(str(source))
    dest = source.parent / "partial"
    r = worktrees.create(p["source"], p["base"], "partial", str(dest), timeout=1)
    assert r["status"] == "uncertain", r
    assert r["retry"] is False and r["found"]["branch"] is True and r["found"]["exists"] is True
    assert r["found"]["listed"] is True and r["found"]["locked"] is True
    assert dest.exists() and git(source, "rev-parse", "refs/heads/partial") == p["base"]
    assert "git worktree list" in r["message"]


def test_a_timeout_before_anything_was_made_can_be_retried(source, monkeypatch):
    p = worktrees.preview(str(source))
    real = worktrees.run

    def never_starts(args, cwd, timeout, write=False):
        if args[:2] == ["worktree", "add"]:
            raise subprocess.TimeoutExpired(["git", *args], timeout)
        return real(args, cwd, timeout, write)

    monkeypatch.setattr(worktrees, "run", never_starts)
    r = worktrees.create(p["source"], p["base"], "later", str(source.parent / "later"))
    assert r["status"] == "rejected" and r["retry"] is True and "try again" in r["message"]
    assert r["leftBranch"] is False


def test_success_that_does_not_match_the_disk_is_uncertain(source, monkeypatch):
    p = worktrees.preview(str(source))
    real = worktrees.run

    def claims_success(args, cwd, timeout, write=False):
        if args[:2] == ["worktree", "add"]:
            return worktrees.Ran(0, "", "")
        return real(args, cwd, timeout, write)

    monkeypatch.setattr(worktrees, "run", claims_success)
    r = worktrees.create(p["source"], p["base"], "ghost", str(source.parent / "ghost"))
    assert r["status"] == "uncertain" and r["found"]["listed"] is False and "isn't where it should be" in r["message"]


def test_the_runner_stops_git_and_its_children_at_the_time_limit(tmp_path):
    marker = tmp_path / "still running"
    script = f"sleep 1; touch '{marker}'"
    with pytest.raises(subprocess.TimeoutExpired):
        worktrees.run(["-c", f"alias.wait=!{script}", "wait"], str(tmp_path), 0.3)
    subprocess.run(["sleep", "1.5"])
    assert not marker.exists()
