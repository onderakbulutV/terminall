"""The library of prompts and commands, with
synthetic stores and a fake gateway: nothing reaches a real terminal or the real config folder."""
import json

from terminall.desktop.bridge import Bridge
from terminall.library import Library, params, render
from terminall.store import Store

from conftest import FakeGateway


# ---------------------------------------------------------------- library
def test_parameters_and_rendering():
    text = "Run {{command:the tests}} in {{folder}} and report {{folder}}\nthen stop\t."
    assert params(text) == [("command", "the tests"), ("folder", None)]
    assert render(text, {"folder": "api"}) == ("Run the tests in api and report api then stop .", [])
    assert render(text, {}) == ("Run the tests in {{folder}} and report {{folder}} then stop .", ["folder"])
    assert render("x {{a}}", {"a": "1\x1b[201~2\n3"})[0] == "x 1[201~2 3"        # no keys in values


def test_library_starts_with_examples_and_saves_atomically(tmp_path):
    path = tmp_path / "cfg" / "library.json"
    lib = Library(str(path))
    assert len(lib.entries) == 6 and not path.exists()                         # examples until the first change
    entry, why = lib.put({"name": "Deploy", "kind": "command", "text": "make deploy ENV={{env:staging}}"})
    assert why == "" and json.loads(path.read_text())["entries"][-1]["name"] == "Deploy"
    again = Library(str(path))
    assert [e.name for e in again.entries] == [e.name for e in lib.entries]
    assert again.put({"id": entry.id, "name": "Deploy", "kind": "command", "text": "make deploy"})[0].id == entry.id
    assert again.delete(entry.id) == "" and again.find(entry.id) is None


def test_library_rejects_bad_entries_and_survives_a_bad_file(tmp_path):
    lib = Library(None)
    assert lib.put({"name": "", "kind": "prompt", "text": "x"})[1] == "it needs a name"
    assert "kind" in lib.put({"name": "x", "kind": "shell", "text": "x"})[1]
    path = tmp_path / "library.json"
    path.write_text("{not json")
    bad = Library(str(path))
    assert bad.problems and len(bad.entries) == 6
    path.write_text(json.dumps({"entries": [{"name": "ok", "kind": "prompt", "text": "hi"}, {"kind": "x"}, 3]}))
    mixed = Library(str(path))
    assert [e.name for e in mixed.entries] == ["ok"] and len(mixed.problems) == 2


def test_staging_checks_the_row(world):
    gw = FakeGateway()
    bridge = Bridge(Store(gw, claude_dir=world, own_tty="ttys009"), gw)
    bridge._store.refresh()
    entries = {e["name"]: e for e in bridge.library_view()["entries"]}
    status, explain = entries["git status"], entries["Explain a part of the code"]
    assert bridge.library_stage(status["id"], {}, "term:ttys005") == {"text": "git status --short --branch",
                                                                       "target": "⌨ api"}
    assert "select a terminal row" in bridge.library_stage(status["id"], {}, "s-1")["error"]
    assert "select an open Claude Code or Codex session" in bridge.library_stage(explain["id"], {"topic": "x"},
                                                                                 "term:ttys005")["error"]
    assert bridge.library_stage(explain["id"], {}, "s-1") == {"error": "Fill in: topic", "missing": ["topic"]}
    staged = bridge.library_stage(explain["id"], {"topic": "the store"}, "s-1")
    assert staged["text"].startswith("Explain how the store works") and staged["target"] == "demo"
    assert gw.calls == []                                                      # staging types nothing


def test_the_preview_is_what_gets_staged(world):
    gw = FakeGateway()
    bridge = Bridge(Store(gw, claude_dir=world, own_tty="ttys009"), gw)
    bridge._store.refresh()
    entry = next(e for e in bridge.library_view()["entries"] if e["name"] == "Run the tests and fix failures")
    values = {"command": "pytest -q\ttests/\x1b"}
    preview = bridge.library_preview(entry["id"], values)
    assert preview["missing"] == [] and preview["text"] == bridge.library_stage(entry["id"], values, "s-1")["text"]


def test_a_flawed_library_doesnt_stop_the_window(world, tmp_path):
    (tmp_path / "library.json").write_text(json.dumps({"entries": [{"name": "ok", "kind": "prompt", "text": "hi"},
                                                                   {"name": "bad", "kind": "shell", "text": "x"}]}))
    gw = FakeGateway()
    bridge = Bridge(Store(gw, claude_dir=world, own_tty="ttys009"), gw, library_path=str(tmp_path / "library.json"))
    assert [e["name"] for e in bridge.library_view()["entries"]] == ["ok"]
    assert any("kind must be prompt or command" in n["message"] for n in bridge.state({})["notices"])
