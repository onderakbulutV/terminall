"""Session tags: the tag file (desktop/tags.py), who a row's tags belong to (Store.tag_owner), the bridge's
tag calls and the Tags column. Everything is synthetic: temporary files, made-up processes and sessions."""
import json
import os
import time

import pytest

from terminall import store as store_module, viewmodel
from terminall.desktop import tags as tags_module
from terminall.desktop.bridge import Bridge
from terminall.desktop.tags import Tags
from terminall.agent.runs import Runner
from terminall.store import Store

from conftest import FakeGateway, TERMINAL
from test_bridge import bridge_for
from test_codex_rollout import PAGINATED
from test_codex_questions import COMMAND
from test_codex_sessions import T1, T2, write_rollout

START = "20260101090000"


def chip_names(cell):
    """The text of a Tags cell's chips (each chip's class also carries its colour, tag-0 … tag-7)."""
    return [text for text, *_ in cell]


def chip(tag_id, name, more=""):
    return [name, f"tag tag-{viewmodel.tag_tone(tag_id)}{more}"]


# ---------------------------------------------------------------------------- the tag file
def test_tags_are_created_renamed_and_deleted_and_names_stay_unique(tmp_path):
    t = Tags(str(tmp_path / "session-tags.json"))
    release, why = t.create("  release  ")
    assert why == "" and release.name == "release"
    assert t.create("Release") == (None, "There is already a tag called “release”.")
    assert t.create("   ")[1] == "A tag needs a name."
    assert t.create("x" * 33)[1] == "Keep tag names to 32 characters."
    dev, _ = t.create("developer")
    assert t.rename(release.id, "DEVELOPER") == "There is already a tag called “developer”."
    assert t.rename(release.id, "Release") == ""            # its own name in another case is fine
    assert t.rename("t00000000", "x") == "That tag no longer exists."
    assert [x["name"] for x in t.catalog()] == ["Release", "developer"]
    assert t.delete(dev.id) == (0, "")
    assert t.delete(dev.id) == (0, "That tag no longer exists.")


def test_one_session_can_have_several_tags_and_one_tag_several_sessions(tmp_path):
    t = Tags(str(tmp_path / "session-tags.json"))
    release, _ = t.create("release")
    dev, _ = t.create("developer")
    assert t.assign("claude:a", [dev.id, release.id], True) == ""
    assert t.assign("claude:b", [dev.id], True) == ""
    assert t.assign("claude:b", [dev.id, dev.id], True) == ""     # the same list again: nothing changes
    assert t.labels() == {"claude:a": ["release", "developer"], "claude:b": ["developer"]}
    assert {x["name"]: x["count"] for x in t.catalog()} == {"release": 1, "developer": 2}
    assert t.assign("claude:a", [release.id], True) == ""        # developer off the first session only
    assert t.labels() == {"claude:a": ["release"], "claude:b": ["developer"]}
    assert t.assign("claude:a", ["t12345678"], True).startswith("A tag in the list was deleted")


def test_renaming_shows_everywhere_and_deleting_takes_the_tag_off_every_session(tmp_path):
    path = tmp_path / "session-tags.json"
    t = Tags(str(path))
    release, _ = t.create("release")
    dev, _ = t.create("developer")
    t.assign("claude:shown", [release.id, dev.id], True)
    t.assign("codex:" + T1, [release.id], True)                   # a closed thread, not on the dashboard
    t.assign("shell:ttys004:812", [release.id], False)            # kept in memory only
    assert t.rename(release.id, "release-ready") == ""
    assert t.labels()["codex:" + T1] == ["release-ready"]
    assert t.delete(release.id) == (3, "")
    assert t.labels() == {"claude:shown": ["developer"]}
    saved = json.loads(path.read_text())
    assert saved == {"version": 1, "tags": [{"id": dev.id, "name": "developer"}], "sessions": {"claude:shown": [dev.id]}}


def test_tags_are_saved_and_read_back_but_memory_only_owners_are_not(tmp_path):
    path = tmp_path / "session-tags.json"
    t = Tags(str(path))
    release, _ = t.create("release")
    t.assign("claude:a", [release.id], True)
    t.assign("shell:ttys004:812", [release.id], False)
    again = Tags(str(path))
    assert again.problems == [] and again.labels() == {"claude:a": ["release"]}
    assert again.catalog() == [{"id": release.id, "name": "release", "count": 1}]


def test_no_file_means_no_tags_and_nothing_is_written_until_a_change(tmp_path):
    path = tmp_path / "session-tags.json"
    t = Tags(str(path))
    assert t.catalog() == [] and t.problems == [] and not path.exists()


def test_an_unreadable_file_is_kept_aside_and_tags_start_empty(tmp_path):
    path = tmp_path / "session-tags.json"
    path.write_text("{ not json")
    t = Tags(str(path))
    aside = [p for p in os.listdir(tmp_path) if p.startswith("session-tags.unreadable-")]
    assert t.catalog() == [] and len(aside) == 1 and (tmp_path / aside[0]).read_text() == "{ not json"
    assert "kept as session-tags.unreadable-" in t.problems[0]
    t.create("release")                                           # saving works again, the old file stays
    assert path.exists() and (tmp_path / aside[0]).exists()


def test_a_file_from_a_newer_terminall_is_never_overwritten(tmp_path):
    path = tmp_path / "session-tags.json"
    path.write_text(json.dumps({"version": 9, "tags": []}))
    t = Tags(str(path))
    assert "newer terminALL" in t.problems[0]
    t.create("release")
    assert json.loads(path.read_text()) == {"version": 9, "tags": []}


def test_bad_entries_are_skipped_and_unknown_tags_dropped(tmp_path):
    path = tmp_path / "session-tags.json"
    path.write_text(json.dumps({"version": 1, "tags": [
        {"id": "t00000001", "name": "release"}, {"id": "t00000002", "name": "RELEASE"}, {"id": "bad", "name": "x"},
        {"id": "t00000003", "name": ""}],
        "sessions": {"claude:a": ["t00000001", "t00000009"], "claude:b": ["t00000009"], "": ["t00000001"]}}))
    t = Tags(str(path))
    assert [x["name"] for x in t.catalog()] == ["release"] and len(t.problems) == 3
    assert t.labels() == {"claude:a": ["release"]}


def test_a_failed_write_changes_nothing(tmp_path, monkeypatch):
    path = tmp_path / "session-tags.json"
    t = Tags(str(path))
    release, _ = t.create("release")
    t.assign("claude:a", [release.id], True)

    def fail(src, dst):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(tags_module.os, "replace", fail)
    assert t.rename(release.id, "shipped").startswith("Couldn't save the tags: No space left on device")
    assert t.delete(release.id) == (0, "Couldn't save the tags: No space left on device. Nothing was changed.")
    assert t.create("developer")[0] is None
    assert t.labels() == {"claude:a": ["release"]} and len(t.catalog()) == 1
    assert [p for p in os.listdir(tmp_path) if p.startswith(".session-tags-")] == []     # no temporary file left


def test_a_windows_tags_move_to_its_thread_and_exited_ones_go(tmp_path):
    t = Tags(str(tmp_path / "session-tags.json"))
    release, _ = t.create("release")
    dev, _ = t.create("developer")
    t.assign("codex:" + T1, [dev.id], True)
    t.assign("codex-run:4100:" + START, [release.id], True)
    assert t.adopt("codex-run:4100:" + START, "codex:" + T1) == ""
    assert t.labels() == {"codex:" + T1: ["release", "developer"]}
    t.assign("shell:ttys004:812:" + START, [dev.id], True)
    assert t.forget(["shell:ttys004:812:" + START]) == ""
    assert t.labels() == {"codex:" + T1: ["release", "developer"]}


def test_old_window_settings_load_as_before_next_to_a_tag_file(world, tmp_path):
    settings = tmp_path / "desktop.json"
    settings.write_text(json.dumps({"hidden_columns": {"sessions": ["model"]}, "appearance": {"theme": "light"}}))
    before = settings.read_text()
    b, _ = bridge_for(world, settings_path=str(settings), tags_path=str(tmp_path / "session-tags.json"))
    s = b.settings()["settings"]
    assert s["hidden_columns"]["sessions"] == ["model"] and s["appearance"]["theme"] == "light"
    b.tag_create("release")
    assert settings.read_text() == before and (tmp_path / "session-tags.json").exists()


# ---------------------------------------------------------------------------- who a row's tags belong to
def test_a_claude_sessions_tags_follow_it_when_it_closes_and_opens_again(world):
    store = Store(FakeGateway(), claude_dir=world, own_tty="ttys009")
    store.refresh()
    assert store.tag_owner("s-1") == ("claude:s-1", True)
    assert store.tag_owner("term:ttys005") == ("shell:ttys005:1:" + START, True)


def test_a_new_shell_on_an_old_tty_starts_without_the_old_shells_tags(world, monkeypatch):
    b, _ = bridge_for(world)
    tag = b.tag_create("release")["id"]
    picker = b.session_tags("term:ttys005")
    assert b.session_tags_save("term:ttys005", picker["owner"], [tag]) == {"names": ["release"], "on": [tag],
                                                                             "name": "⌨ api"}
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(TERMINAL, shell_pid=77)])
    b._store.request_terminal_rescan()
    b._store.refresh()
    assert b.session_tags("term:ttys005")["tags"] == [{"id": tag, "name": "release", "count": 1, "on": False,
                                                       "tone": viewmodel.tag_tone(tag)}]
    # the picker opened for the old shell can't put its tags on the new one
    assert "nothing was saved" in b.session_tags_save("term:ttys005", picker["owner"], [tag])["error"]


def test_a_shell_whose_start_time_is_unknown_keeps_its_tags_in_memory_only(world, monkeypatch, tmp_path):
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {})
    path = tmp_path / "session-tags.json"
    b, _ = bridge_for(world, tags_path=str(path))
    tag = b.tag_create("release")["id"]
    picker = b.session_tags("term:ttys005")
    assert picker["owner"] == "shell:ttys005:1" and picker["durable"] is False
    b.session_tags_save("term:ttys005", picker["owner"], [tag])
    assert json.loads(path.read_text())["sessions"] == {}
    assert b.session_tags("term:ttys005")["tags"][0]["on"]


def codex_store(tmp_path, monkeypatch, procs, screens=None):
    """procs: [(pid, tty, args)], each started at START. Like test_codex_sessions.make_store."""
    claude = tmp_path / "claude"
    (claude / "sessions").mkdir(parents=True, exist_ok=True)
    (claude / "projects").mkdir(exist_ok=True)
    table = {}
    for pid, tty, args in procs:
        table.setdefault(tty, []).append(dict(pid=pid, pgid=pid, tpgid=pid, sec=60, args=args, name="codex"))
    monkeypatch.setattr(store_module, "tty_process_table", lambda: table)
    monkeypatch.setattr(store_module, "working_dirs", lambda pids: {p: "/tmp/proj" for p in pids})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [])
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {p: START for p in pids})

    class Screens(FakeGateway):
        def read_tabs(self, ttys):
            return {t: ("", "", (screens or {}).get(t, "")) for t in ttys}
    store = Store(Screens(), claude_dir=str(claude), own_tty="ttys009", codex_home=str(tmp_path / "codex"))
    store.refresh()
    return store


FOOTER = "› Ask Codex to do anything\n\n  GPT-6.2-Sol high · /tmp/proj · Fix the login bug\n"


@pytest.fixture
def thread(tmp_path):
    home = tmp_path / "codex"
    home.mkdir()
    write_rollout(home, T1, PAGINATED)
    (home / "session_index.jsonl").write_text(json.dumps({"id": T1, "thread_name": "Fix the login bug"}) + "\n")
    return home


def test_a_codex_threads_tags_follow_it_into_history_and_a_resume_under_a_new_pid(tmp_path, monkeypatch, thread):
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", f"codex resume {T1}")])
    assert store.tag_owner("codex:4100") == (f"codex:{T1}", True)
    store = codex_store(tmp_path, monkeypatch, [])
    assert store.tag_owner(f"codex:{T1}") == (f"codex:{T1}", True)                    # closed: in the history
    store = codex_store(tmp_path, monkeypatch, [(5200, "ttys011", f"codex resume {T1}")])
    assert store.tag_owner("codex:5200") == (f"codex:{T1}", True)                     # resumed, another pid


def test_a_thread_known_from_the_footer_stays_the_owner_while_a_prompt_hides_it(tmp_path, monkeypatch, thread):
    screens = {"ttys007": FOOTER}
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", "codex"), (4200, "ttys008", "codex")], screens)
    assert store.tag_owner("codex:4100") == (f"codex:{T1}", True)
    assert store.codex_adoptions == {f"codex-run:4100:{START}": f"codex:{T1}"}
    screens["ttys007"] = COMMAND                                  # an approval prompt: no footer on screen
    store.request_terminal_rescan()
    store.refresh()
    assert store.tag_owner("codex:4100") == (f"codex:{T1}", True)


def test_a_thread_guessed_from_the_folder_keeps_the_tags_on_the_window(tmp_path, monkeypatch, thread):
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", "codex")])
    assert store.find_session("codex:4100").main is not None                         # the only codex there
    assert store.tag_owner("codex:4100") == (f"codex-run:4100:{START}", True)
    assert store.codex_adoptions == {}


def test_two_codex_windows_in_one_folder_keep_their_own_tags(tmp_path, monkeypatch, thread):
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", "codex"), (4200, "ttys008", "codex")])
    assert store.tag_owner("codex:4100") == (f"codex-run:4100:{START}", True)
    assert store.tag_owner("codex:4200") == (f"codex-run:4200:{START}", True)


def test_a_window_tagged_before_its_thread_was_known_hands_its_tags_to_the_thread(tmp_path, monkeypatch, thread):
    screens = {}
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", "codex"), (4200, "ttys008", "codex")], screens)
    b = Bridge(store, store.gateway, runner=Runner({}))
    tag = b.tag_create("release")["id"]
    picker = b.session_tags("codex:4100")
    assert picker["owner"] == f"codex-run:4100:{START}"
    b.session_tags_save("codex:4100", picker["owner"], [tag])
    screens["ttys007"] = FOOTER                                   # its title shows: now known for sure
    store.request_terminal_rescan()
    store.refresh()
    b._tags_tick()
    assert b._tags.labels() == {f"codex:{T1}": ["release"]}
    state = b.state({"selected": "codex:4100"})
    row = next(r for r in state["sessions"]["rows"] if r["key"] == "codex:4100")
    assert chip_names(row["cells"]["tags"]) == ["release"]


def test_tags_of_exited_processes_go_but_a_failed_ps_drops_nothing(world, monkeypatch):
    b, _ = bridge_for(world)
    tag = b.tag_create("release")["id"]
    b.session_tags_save("term:ttys005", b.session_tags("term:ttys005")["owner"], [tag])
    b.session_tags_save("s-1", "claude:s-1", [tag])
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {})              # ps failed
    b._tags_tick()
    assert len(b._tags.labels()) == 2
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {os.getpid(): START})   # the shell exited
    b._tags_checked = 0
    b._tags_tick()
    assert b._tags.labels() == {"claude:s-1": ["release"]}


# ---------------------------------------------------------------------------- the bridge and the dashboard
def test_the_picker_saves_for_the_row_it_opened_for_whatever_is_selected_now(world):
    b, _ = bridge_for(world)
    release = b.tag_create("release")["id"]
    dev = b.tag_create("developer")["id"]
    picker = b.session_tags("s-1")
    assert (picker["owner"], picker["name"], picker["durable"]) == ("claude:s-1", "demo", True)
    assert [t["on"] for t in picker["tags"]] == [False, False]
    b.state({"selected": "term:ttys005"})                         # another row is selected meanwhile
    assert b.session_tags_save("s-1", picker["owner"], [release, dev]) == {"names": ["release", "developer"],
                                                                           "on": [release, dev], "name": "demo"}
    assert b._tags.labels() == {"claude:s-1": ["release", "developer"]}
    assert "nothing was saved" in b.session_tags_save("s-1", "", [release])["error"]
    assert b.session_tags("gone") == {"error": "Select a Claude Code, Codex or terminal row to tag it."}


def test_a_made_up_owner_is_refused(world):
    b, _ = bridge_for(world)
    release = b.tag_create("release")["id"]
    assert "nothing was saved" in b.session_tags_save("s-1", "claude:someone-else", [release])["error"]
    assert b._tags.labels() == {}


def test_tags_show_next_to_the_session_and_follow_renames_and_deletes(world):
    b, _ = bridge_for(world)
    state = b.state({})
    assert state["sessions"]["unused"] == ["tags"]               # nothing tagged yet: the column stays hidden
    assert ["tags", "Tags", "left"] in state["sessions"]["columns"]
    ids = [b.tag_create(n)["id"] for n in ("release", "developer", "qa")]
    b.session_tags_save("s-1", "claude:s-1", ids)
    b.session_tags_save("term:ttys005", b.session_tags("term:ttys005")["owner"], [ids[1]])
    state = b.state({})
    assert state["sessions"]["unused"] == []
    rows = {r["key"]: r["cells"]["tags"] for r in state["sessions"]["rows"]}
    assert rows == {"s-1": [chip(ids[0], "release"), chip(ids[1], "developer"), ["+1", "tag-more"]],
                    "term:ttys005": [chip(ids[1], "developer")]}
    details = b.state({"selected": "s-1"})["details"]
    assert details["taggable"] and [["Tags: ", "muted"], chip(ids[0], "release"), chip(ids[1], "developer"),
                                    chip(ids[2], "qa")] in details["lines"]
    assert b.tag_rename(ids[1], "dev")["tags"][1]["name"] == "dev"
    assert b.tag_delete(ids[0])["removed"] == 1
    rows = {r["key"]: r["cells"]["tags"] for r in b.state({})["sessions"]["rows"]}
    assert rows == {"s-1": [chip(ids[1], "dev"), chip(ids[2], "qa")], "term:ttys005": [chip(ids[1], "dev")]}
    assert b.tags_view()["tags"] == [{"id": ids[1], "name": "dev", "count": 2, "tone": viewmodel.tag_tone(ids[1])},
                                     {"id": ids[2], "name": "qa", "count": 1, "tone": viewmodel.tag_tone(ids[2])}]


def test_the_tags_column_can_be_hidden_like_any_other(world, tmp_path):
    b, _ = bridge_for(world, settings_path=str(tmp_path / "desktop.json"))
    saved = b.save_settings({**b.settings()["settings"], "hidden_columns": {"sessions": ["tags"]}})
    assert saved["problems"] == [] and saved["settings"]["hidden_columns"]["sessions"] == ["tags"]


def test_rows_without_tags_and_closed_rows(world):
    store = Store(FakeGateway(), claude_dir=world, own_tty="ttys009")
    store.refresh()
    assert viewmodel.tag_cell([]) == []
    assert viewmodel.tag_cell([["t00000001", "release"]], live=False) == [chip("t00000001", "release", " dim")]
    assert viewmodel.tag_tone("t00000001") == viewmodel.tag_tone("t00000001") in range(viewmodel.TAG_TONES)
    assert viewmodel.sessions(store, False, time.time())["unused"] == ["tags"]
    details = viewmodel.details(store, "s-1", time.time())
    assert details["lines"][1][1][0] == "none yet · give this row a role, such as release or developer, in Settings › Tags"


def test_a_new_thread_in_the_same_codex_window_ends_the_old_threads_hold(tmp_path, monkeypatch, thread):
    screens = {"ttys007": FOOTER}
    store = codex_store(tmp_path, monkeypatch, [(4100, "ttys007", "codex")], screens)
    assert store.tag_owner("codex:4100") == (f"codex:{T1}", True)
    write_rollout(tmp_path / "codex", T2, PAGINATED, attached=time.time() + 5)     # /new: a newer thread
    screens["ttys007"] = COMMAND                                  # a prompt hides the footer meanwhile
    store.request_terminal_rescan()
    store.request_history_rescan()
    store.refresh()
    assert store.find_session("codex:4100").main.thread_id == T2                    # guessed from the folder
    assert store.tag_owner("codex:4100") == (f"codex-run:4100:{START}", True)       # not T1's tags any more


def test_a_failed_ps_keeps_the_rows_owners(world, monkeypatch):
    b, _ = bridge_for(world)
    tag = b.tag_create("release")["id"]
    owner = b.session_tags("term:ttys005")["owner"]
    b.session_tags_save("term:ttys005", owner, [tag])
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {})
    b._store.request_terminal_rescan()
    b._store.refresh()
    assert b._store.tag_owner("term:ttys005") == (owner, True)
    assert chip_names(b.state({})["sessions"]["rows"][-1]["cells"]["tags"]) == ["release"]


def test_tags_are_still_on_their_rows_after_a_restart(world, tmp_path):
    path = str(tmp_path / "session-tags.json")
    b, _ = bridge_for(world, tags_path=path)
    tag = b.tag_create("release")["id"]
    b.session_tags_save("s-1", "claude:s-1", [tag])
    b.session_tags_save("term:ttys005", b.session_tags("term:ttys005")["owner"], [tag])
    again, _ = bridge_for(world, tags_path=path)                  # terminALL started again: same shell, same session
    rows = {r["key"]: chip_names(r["cells"]["tags"]) for r in again.state({})["sessions"]["rows"]}
    assert rows == {"s-1": ["release"], "term:ttys005": ["release"]}


def test_ps_start_times_are_read_in_any_language():
    from terminall.system.processes import _lstart
    assert _lstart(["Wed", "Dec", "9", "17:30:54", "2026"]) == "20261209173054"
    assert _lstart(["Çar", "9", "Ara", "17:30:54", "2026"]) == ""       # not the C locale's shape: unknown
    assert _lstart(["Wed", "Dec", "9", "17:30", "2026"]) == ""


def test_settings_lists_every_row_with_its_tags_and_saves_a_click_for_that_row(world):
    b, _ = bridge_for(world)
    release = b.tag_create("release")["id"]
    dev = b.tag_create("developer")["id"]
    data = b.tag_assignments()
    assert [t["name"] for t in data["tags"]] == ["release", "developer"]
    rows = {r["key"]: r for r in data["rows"]}
    assert set(rows) == {"s-1", "term:ttys005"}
    assert {k: (r["kind"], r["kindLabel"], r["name"], r["where"], r["live"], r["on"]) for k, r in rows.items()} == {
        "s-1": ("claude", "Claude", "demo", "ttys001", True, []),
        "term:ttys005": ("terminal", "Terminal", "api", "ttys005", True, [])}
    shell = rows["term:ttys005"]
    assert b.session_tags_save(shell["key"], shell["owner"], [dev, release])["on"] == [release, dev]
    assert {r["key"]: r["on"] for r in b.tag_assignments()["rows"]} == {"s-1": [], "term:ttys005": [release, dev]}
    assert [t["count"] for t in b.tag_assignments()["tags"]] == [1, 1]


def test_closed_sessions_are_listed_only_when_asked(world, tmp_path):
    projects = tmp_path / "projects" / "-tmp"
    projects.mkdir(parents=True)
    from conftest import assistant, user
    (projects / "old-1.jsonl").write_text(user(time.time() - 600, "hello") + "\n"
                                          + assistant(time.time() - 590, "m1", [{"type": "text", "text": "hi"}], stop="end_turn") + "\n")
    b, _ = bridge_for(world)
    assert "old-1" not in {r["key"] for r in b.tag_assignments()["rows"]}
    old = next(r for r in b.tag_assignments(True)["rows"] if r["key"] == "old-1")
    assert (old["live"], old["owner"], old["where"]) == (False, "claude:old-1", "")
