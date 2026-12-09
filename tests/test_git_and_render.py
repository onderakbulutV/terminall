import subprocess

from terminall import git
from terminall.changes import badge_for, diff_lines, file_lines
from terminall.tui.render import diff_to_text


def test_status_entries_and_counts(repo):
    entries = {e["path"]: e for e in git.status_entries(str(repo))}
    assert entries["app.py"]["xy"].strip() == "M" and (entries["app.py"]["adds"], entries["app.py"]["dels"]) == ("1", "1")
    assert entries["new.py"]["xy"] == "??" and entries["new.py"]["adds"] == "2"
    assert badge_for(entries["app.py"]["xy"]) == "M" and badge_for("??") == "??"


def test_root_lookup_walks_up_but_stays_inside_home(repo, monkeypatch):
    assert git.find_root(str(repo / "sub" / "dir"), {}) is None     # outside the home folder: never searched
    monkeypatch.setattr(git, "HOME", str(repo.parent))
    assert git.find_root(str(repo / "sub" / "dir"), {}) == str(repo)


def test_ignored_and_diff(repo):
    assert git.ignored_paths(str(repo), ["secret.txt", "app.py"]) == {"secret.txt"}
    assert "+b = 3" in git.file_diff(str(repo), "app.py", "dirty")


def test_diff_rendering_numbers_old_and_new_lines():
    raw = "diff --git a/x b/x\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n"
    lines = diff_to_text(raw).plain.splitlines()
    assert lines[2].startswith("    1     1 │  keep")
    assert lines[3].startswith("    2       │ -old")
    assert lines[4].startswith("          2 │ +new")


def test_diff_lines_are_plain_records_with_line_numbers():
    raw = "diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -3,2 +3,2 @@\n keep\n-old\n+new\n\\ No newline at end of file\n"
    lines, more = diff_lines(raw)
    assert [k for k, *_ in lines] == ["file", "meta", "path", "path", "hunk", "ctx", "del", "add", "note"]
    assert lines[5][1:3] == (3, 3) and lines[6][1:3] == (4, None) and lines[7][1:3] == (None, 4)
    assert more == 0 and diff_lines(raw, max_lines=2)[1] == len(raw.splitlines()) - 2


def test_file_lines_refuse_binary_and_missing_files(tmp_path):
    (tmp_path / "a.txt").write_text("one\ntwo\nthree\n")
    (tmp_path / "b.bin").write_bytes(b"\x00\x01")
    assert file_lines(str(tmp_path / "a.txt"), max_lines=2) == (["one", "two"], 1, "")
    assert file_lines(str(tmp_path / "b.bin"))[2].startswith("binary")
    assert file_lines(str(tmp_path / "missing"))[2].startswith("could not read")


# ---------------------------------------------------------------------------- what one background run changed
def g(root, *args):
    return subprocess.run(["git", "-C", str(root), "-c", "user.name=T", "-c", "user.email=t@example.com", *args],
                          check=True, capture_output=True, text=True).stdout


def clean_repo(tmp_path):
    root = tmp_path / "r"
    root.mkdir()
    g(root, "init", "-q", "-b", "main")
    (root / "a.py").write_text("a = 1\n")
    (root / "b.py").write_text("b = 1\n")
    g(root, "add", "-A")
    g(root, "commit", "-q", "-m", "init")
    return root


def changed(start, root):
    return git.run_changes(start, git.snapshot(str(root)))


def files(out):
    return {f["path"]: (f["status"], f["committed"], f["uncommitted"]) for f in out["files"]}


def test_a_clean_start_lists_only_what_changed_after_it(tmp_path):
    root = clean_repo(tmp_path)
    start = git.snapshot(str(root))
    assert start["head"] and start["branch"] == "main" and start["dirty"] == {}
    assert changed(start, root)["files"] == [] and changed(start, root)["commits"] == []
    (root / "a.py").write_text("a = 2\n")
    (root / "new.py").write_text("x\n")
    (root / "b.py").unlink()
    assert files(changed(start, root)) == {"a.py": ("modified", False, True), "new.py": ("added", False, True),
                                          "b.py": ("deleted", False, True)}


def test_edits_made_before_the_run_are_left_out_unless_changed_again(tmp_path):
    root = clean_repo(tmp_path)
    (root / "a.py").write_text("a = 2\n")             # before the run
    (root / "b.py").write_text("b = 2\n")
    start = git.snapshot(str(root))
    assert set(start["dirty"]) == {"a.py", "b.py"}
    (root / "b.py").write_text("b = 3\n")             # the run edits an already modified file again
    assert files(changed(start, root)) == {"b.py": ("modified", False, True)}
    g(root, "checkout", "--", "a.py")                 # and undoes the other
    assert files(changed(start, root))["a.py"] == ("reverted", False, True)


def test_new_commits_and_uncommitted_changes_are_listed_once_each(tmp_path):
    root = clean_repo(tmp_path)
    start = git.snapshot(str(root))
    (root / "a.py").write_text("a = 2\n")
    g(root, "mv", "b.py", "c.py")
    g(root, "commit", "-q", "-am", "Change a and rename b")
    (root / "a.py").write_text("a = 3\n")             # changed again after the commit
    (root / "d.py").write_text("d\n")
    out = changed(start, root)
    assert [c["subject"] for c in out["commits"]] == ["Change a and rename b"] and not out["ambiguous"]
    assert files(out) == {"a.py": ("modified", True, True), "c.py": ("renamed", True, False),
                          "d.py": ("added", False, True)}
    assert next(f for f in out["files"] if f["path"] == "c.py")["old"] == "b.py"
    assert [f["path"] for f in out["files"]] == ["a.py", "c.py", "d.py"]


def test_a_branch_switch_is_said(tmp_path):
    root = clean_repo(tmp_path)
    g(root, "checkout", "-q", "-b", "other")
    (root / "o.py").write_text("o\n")
    g(root, "add", "-A")
    g(root, "commit", "-q", "-m", "other work")
    g(root, "checkout", "-q", "main")
    start = git.snapshot(str(root))
    g(root, "checkout", "-q", "other")
    out = changed(start, root)
    assert "from main to other" in out["ambiguous"] and [c["subject"] for c in out["commits"]] == ["other work"]
    assert files(out) == {"o.py": ("added", True, False)}


def test_a_reset_or_rebase_away_from_the_start_is_said(tmp_path):
    root = clean_repo(tmp_path)
    (root / "a.py").write_text("a = 2\n")
    g(root, "commit", "-q", "-am", "second")
    start = git.snapshot(str(root))
    g(root, "reset", "-q", "--hard", "HEAD~1")
    out = changed(start, root)
    assert "doesn't contain the one it started at" in out["ambiguous"]


def test_a_folder_outside_git_has_no_snapshot(tmp_path):
    assert git.snapshot(str(tmp_path)) is None


def test_a_file_changed_again_is_still_found_when_git_cant_read_contents(tmp_path, monkeypatch):
    root = clean_repo(tmp_path)
    (root / "b.py").write_text("b = 2\n")             # modified before the run
    real = git._git
    monkeypatch.setattr(git, "_git", lambda r, *a, **k: (False, "") if a[0] == "hash-object" else real(r, *a, **k))
    start = git.snapshot(str(root))
    assert start["partial"]
    (root / "b.py").write_text("b = 22\n")            # changed again (another size)
    out = changed(start, root)
    assert out["partial"] and files(out) == {"b.py": ("modified", False, True)}


def test_a_file_staged_again_is_found_though_its_worktree_content_is_the_same(tmp_path):
    root = clean_repo(tmp_path)
    (root / "a.py").write_text("a = 2\n")
    g(root, "add", "a.py")
    (root / "a.py").write_text("a = 3\n")             # staged and unstaged changes before the run
    start = git.snapshot(str(root))
    (root / "a.py").write_text("a = 4\n")
    g(root, "add", "a.py")                            # the run stages something else...
    (root / "a.py").write_text("a = 3\n")             # ...and leaves the worktree as it was
    assert files(changed(start, root)) == {"a.py": ("modified", False, True)}


def test_staged_changes_are_found_before_the_first_commit(tmp_path):
    root = tmp_path / "r"
    root.mkdir()
    g(root, "init", "-q", "-b", "main")
    (root / "a.py").write_text("a = 1\n")
    g(root, "add", "a.py")
    (root / "a.py").write_text("a = 2\n")
    start = git.snapshot(str(root))
    assert not start["head"] and not start["partial"]
    (root / "a.py").write_text("a = 3\n")
    g(root, "add", "a.py")
    (root / "a.py").write_text("a = 2\n")
    assert files(changed(start, root)) == {"a.py": ("modified", False, True)}


def test_staged_contents_that_cant_be_read_make_the_snapshot_partial(tmp_path, monkeypatch):
    root = clean_repo(tmp_path)
    (root / "a.py").write_text("a = 2\n")
    real = git._git
    monkeypatch.setattr(git, "_git", lambda r, *a, **k: (False, "") if a[0] == "diff-index" else real(r, *a, **k))
    assert git.snapshot(str(root))["partial"]
