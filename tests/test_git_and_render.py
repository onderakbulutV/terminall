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
