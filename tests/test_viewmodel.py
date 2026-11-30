"""The desktop app's data: plain, JSON-ready, built from the same store as the terminal interface."""
import json
import re
import time

import pytest

from terminall import viewmodel
from terminall.changes import COMMITTED, DIRTY, NO_DIFF, UNTRACKED, ChangedFile
from terminall.demo import build_demo

COLOR = re.compile(r"^#[0-9a-f]{6}$", re.I)


@pytest.fixture(scope="module")
def demo():
    store, _ = build_demo()
    store.refresh()
    return store


def all_spans(value):
    """Every [text, classes, colour?] span inside a piece of the state."""
    if isinstance(value, list) and len(value) in (2, 3) and isinstance(value[0], str) and isinstance(value[1], str):
        yield value
    elif isinstance(value, list):
        for v in value:
            yield from all_spans(v)
    elif isinstance(value, dict):
        for v in value.values():
            yield from all_spans(v)


def test_state_is_plain_json_with_well_formed_spans(demo):
    with demo.lock:
        state = viewmodel.state(demo, None, include_closed=False, files_all=True, feed_all=True)
    assert json.loads(json.dumps(state)) == state
    spans = list(all_spans([state["header"], state["sessions"]["rows"], state["details"], state["feed"]["lines"]]))
    assert spans
    for span in spans:
        assert all(c.isalnum() for c in span[1].replace(" ", ""))      # tone names only, never markup
        if len(span) == 3:
            assert COLOR.match(span[2])


def test_selection_falls_back_to_the_first_row_and_rows_are_grouped(demo):
    with demo.lock:
        state = viewmodel.state(demo, "gone", include_closed=False, files_all=True, feed_all=True)
    rows = state["sessions"]["rows"]
    assert state["selected"] == rows[0]["key"]
    assert {r["key"] for r in rows if r["key"].startswith("term:")} == {"term:ttys004", "term:ttys005"}
    # one project name per group; the rows below it get the continuation mark
    projects = [r["cells"]["project"][0][0] for r in rows]
    assert projects.count("〃") == len(rows) - len(set(projects) - {"〃"})


def test_details_and_files_follow_the_selected_row(demo):
    with demo.lock:
        first = viewmodel.state(demo, None, False, True, True)
        sid = next(r["key"] for r in first["sessions"]["rows"] if r["key"].endswith("0003"))
        state = viewmodel.state(demo, sid, False, files_all=False, feed_all=False)
    assert state["details"]["title"] == "Details · Claude"
    assert state["details"]["lines"][0][0][0] == "Empty order list crash"
    assert state["files"]["rows"] and all(r["cells"]["s"][0][0] == "mobile-app" for r in state["files"]["rows"])
    assert state["files"]["title"].endswith("only mobile-app")


def test_terminal_rows_show_the_screen_and_no_costs(demo):
    with demo.lock:
        state = viewmodel.state(demo, "term:ttys004", False, True, True)
    row = next(r for r in state["sessions"]["rows"] if r["key"] == "term:ttys004")
    assert row["cells"]["cost"] == [["-", "line"]]
    assert row["cells"]["spark"]["color"] and len(row["cells"]["spark"]["bars"]) == 12
    assert state["details"]["title"] == "Details · terminal"
    assert any("localhost:5173" in "".join(s[0] for s in line) for line in state["details"]["lines"])


def test_sparkline_scales_to_the_busiest_bucket():
    assert viewmodel.sparkline([0, 2, 4], "#ffffff") == {"bars": [0, 0.5, 1], "color": "#ffffff"}
    assert viewmodel.sparkline([0, 0], "#ffffff")["bars"] == [0, 0]


def test_feed_marks_running_steps_and_fresh_lines(demo):
    with demo.lock:
        feed = viewmodel.feed(demo, None, True, time.time())
    assert feed["lines"] and any(line["running"] for line in feed["lines"])
    assert all(set(line) >= {"key", "time", "who", "what", "status"} for line in feed["lines"])


def test_replies_list_a_sessions_messages_and_skip_terminals(demo):
    with demo.lock:
        sid = next(s.sid for s in demo.all_sessions() if s.name == "docs-site")
        data = viewmodel.replies(demo, sid)
        assert viewmodel.replies(demo, "term:ttys004") is None and viewmodel.replies(demo, "gone") is None
    assert data["title"] == "Replies · docs-site"
    assert {t["role"] for t in data["turns"]} <= {"you", "claude"} and data["turns"]
    assert json.loads(json.dumps(data)) == data


def changed(repo, rel, badge, kind, **kw):
    return ChangedFile(root=str(repo), rel=rel, abs=str(repo / rel), badge=badge, kind=kind, **kw)


def test_changes_list_groups_files_and_uses_the_given_keys(repo):
    files = [changed(repo, "new.py", "??", UNTRACKED, adds="2", dels="0"),
             changed(repo, "app.py", "M", DIRTY, adds="1", dels="1", by="demo"),
             ChangedFile(root=None, rel="/elsewhere/notes.md", abs="/elsewhere/notes.md", badge="·", kind=NO_DIFF)]
    keys = {id(f): f"1:{i}" for i, f in enumerate(files)}
    data = viewmodel.changes("demo", files, keys, all_repos=False)
    assert data["title"] == "Git changes · demo · 2 uncommitted · 3 files"
    assert len(data["groups"]) == 2 and data["groups"][-1]["label"][0][0] == "files outside git"
    names = [[f["id"] for folder in g["folders"] for f in folder["files"]] for g in data["groups"]]
    assert names == [["1:1", "1:0"], ["1:2"]]                       # by name inside a folder
    assert json.loads(json.dumps(data)) == data


def test_a_changed_file_shows_its_diff_or_its_contents(repo):
    view = viewmodel.change(changed(repo, "app.py", "M", DIRTY, adds="1", dels="1"))
    kinds = [line[0] for line in view["lines"]]
    assert "del" in kinds and "add" in kinds and view["header"][0][0][0] == "app.py"
    assert ["add", None, 2, "+b = 3"] in view["lines"]

    view = viewmodel.change(changed(repo, ".gitignore", "⊘", NO_DIFF))
    assert view["lines"] == [["src", None, 1, "secret.txt"]] and not view["note"]

    view = viewmodel.change(changed(repo, "app.py", "✓", COMMITTED), raw_diff="")
    assert view["note"].startswith("No change to this file") and view["lines"][1] == ["src", None, 2, "b = 3"]
