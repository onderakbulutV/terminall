import subprocess

import pytest

from terminall import git
from terminall.changes import badge_for
from terminall.tui.render import diff_to_text


@pytest.fixture
def repo(tmp_path):
    def run(*args):
        subprocess.run(["git", "-C", str(tmp_path), *args], check=True, capture_output=True)
    run("init", "-q")
    run("config", "user.email", "test@example.com")
    run("config", "user.name", "Test")
    (tmp_path / "app.py").write_text("a = 1\nb = 2\n")
    (tmp_path / ".gitignore").write_text("secret.txt\n")
    run("add", "-A")
    run("commit", "-q", "-m", "init")
    (tmp_path / "app.py").write_text("a = 1\nb = 3\n")
    (tmp_path / "new.py").write_text("x\ny\n")
    return tmp_path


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
