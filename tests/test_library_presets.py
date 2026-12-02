"""The library of prompts and commands, project presets and the side-by-side comparison, with
synthetic stores and a fake gateway: nothing reaches a real terminal or the real config folder."""
import json
import subprocess

import pytest

from terminall import library
from terminall import presets as presets_module
from terminall.desktop import settings as desktop_settings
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
    assert len(lib.entries) == len(library.STARTERS) and not path.exists()     # examples until the first change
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
    assert bad.problems and len(bad.entries) == len(library.STARTERS)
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


# ---------------------------------------------------------------- presets
@pytest.fixture
def folders(tmp_path):
    out = {}
    for name in ("api", "web"):
        (tmp_path / name).mkdir()
        out[name] = str(tmp_path / name)
    return out


def preset_data(folders, layout=None):
    return {"name": "Morning", "items": [
        {"folder": "/tmp", "kind": "claude", "title": "reused"},
        {"folder": folders["api"], "kind": "codex", "title": "api codex"},
        {"folder": folders["web"], "kind": "terminal", "title": "web shell"},
        {"folder": "/no/such/folder", "kind": "claude"},
    ], "layout": layout}


def test_a_preset_plan_reuses_opens_and_skips(world, folders):
    gw = FakeGateway()
    store = Store(gw, claude_dir=world, own_tty="ttys009")
    store.refresh()
    preset, why = presets_module.check(preset_data(folders))
    with store.lock:
        rows = presets_module.plan(store, preset)
    assert [(r["action"], r.get("key")) for r in rows] == [("reuse", "s-1"), ("open", None), ("open", None),
                                                            ("skip", None)]
    results = presets_module.launch(gw, rows, preset)
    assert [r["result"] for r in results] == ["reused", "opened", "opened", "skipped"]
    assert gw.calls == [("open", folders["api"], "codex", "api codex"), ("open", folders["web"], "terminal", "web shell")]


def test_one_failed_window_doesnt_stop_the_others(world, folders):
    class Flaky(FakeGateway):
        def open_window(self, path, mode="terminal", title=""):
            self.calls.append(("open", path, mode, title))
            return (False, "Terminal refused") if mode == "codex" else (True, "ttys050")

    gw = Flaky()
    store = Store(gw, claude_dir=world, own_tty="ttys009")
    store.refresh()
    bridge = Bridge(store, gw)
    saved = bridge.preset_save(preset_data(folders))
    out = bridge.preset_open(saved["id"])
    assert [r["result"] for r in out["results"]] == ["reused", "failed", "opened", "skipped"]
    assert "Terminal refused" in out["results"][1]["why"]
    assert "Terminal refused" in bridge.state({})["notices"][0]["message"]


def test_a_preset_can_bring_its_layout(world, folders, tmp_path):
    gw = FakeGateway()
    store = Store(gw, claude_dir=world, own_tty="ttys009")
    store.refresh()
    bridge = Bridge(store, gw, settings_path=str(tmp_path / "d.json"), presets_path=str(tmp_path / "presets.json"))
    layout = [{"id": "sessions", "x": 0, "y": 0, "w": 12, "h": 6}, {"id": "feed", "x": 0, "y": 6, "w": 12, "h": 6}]
    saved = bridge.preset_save(preset_data(folders, layout))
    assert bridge.preset_open(saved["id"])["layout"] is None                     # not unless asked
    out = bridge.preset_open(saved["id"], True)
    assert out["layout"] == layout and bridge.settings()["settings"]["layout"] == layout
    reloaded = presets_module.Presets(str(tmp_path / "presets.json"), desktop_settings.clean_layout)
    assert reloaded.presets[0].layout == layout and reloaded.presets[0].name == "Morning"


def test_a_preset_of_what_is_open(world, tmp_path):
    gw = FakeGateway()
    store = Store(gw, claude_dir=world, own_tty="ttys009")
    store.refresh()
    bridge = Bridge(store, gw, presets_path=str(tmp_path / "presets.json"))
    saved = bridge.preset_from_current("Now", True)
    view = bridge.presets_view()
    preset = next(p for p in view["presets"] if p["id"] == saved["id"])
    assert [(i["kind"], i["folder"]) for i in preset["items"]] == [("claude", "/tmp"), ("terminal", "/tmp")]
    assert preset["layout"] and [r["action"] for r in view["plans"][saved["id"]]] == ["reuse", "reuse"]


def test_bad_presets_are_refused(folders):
    assert presets_module.check({"name": "x", "items": [{"folder": "relative/path", "kind": "claude"}]})[0] is None
    assert presets_module.check({"name": "x", "items": [{"folder": "/tmp", "kind": "vim"}]})[0] is None
    preset, _ = presets_module.check(dict(preset_data(folders), layout=[{"id": "nope"}]), desktop_settings.clean_layout)
    assert preset.layout is None                                               # an invalid layout is dropped


# ---------------------------------------------------------------- comparison
def test_compare_two_sessions(tmp_path, monkeypatch):
    from terminall import git
    from test_agent import World
    monkeypatch.setattr(git, "HOME", str(tmp_path))          # git roots are only looked for under the home folder
    w = World(tmp_path, monkeypatch)
    bridge = Bridge(w.store, w.gateway)
    replies = bridge.compare_replies("11111111-1111-4111-8111-111111111111", "codex:5100")
    assert replies["left"]["title"].startswith("Replies · terminall") and replies["right"]["agent"] == "Codex"
    for repo, name in (("terminall", "a.py"), ("paperbell", "b.py")):
        root = tmp_path / "code" / repo
        (root / name).write_text("x = 1\n")
        for args in (["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init"]):
            subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)
        (root / name).write_text("x = 2\n")
    changes = bridge.compare_changes("11111111-1111-4111-8111-111111111111", "codex:5100")
    left = [f for g in changes["left"]["groups"] for folder in g["folders"] for f in folder["files"]]
    right = [f for g in changes["right"]["groups"] for folder in g["folders"] for f in folder["files"]]
    name = lambda row: row["label"][1][0]
    assert [name(f) for f in left] == ["a.py"] and [name(f) for f in right] == ["b.py"]
    assert "error" not in bridge.change(left[0]["id"]) and "error" not in bridge.change(right[0]["id"])


def test_the_preview_is_what_gets_staged(world):
    gw = FakeGateway()
    bridge = Bridge(Store(gw, claude_dir=world, own_tty="ttys009"), gw)
    bridge._store.refresh()
    entry = next(e for e in bridge.library_view()["entries"] if e["name"] == "Run the tests and fix failures")
    values = {"command": "pytest -q\ttests/\x1b"}
    preview = bridge.library_preview(entry["id"], values)
    assert preview["missing"] == [] and preview["text"] == bridge.library_stage(entry["id"], values, "s-1")["text"]


def test_flawed_files_dont_stop_the_window(world, tmp_path):
    (tmp_path / "library.json").write_text(json.dumps({"entries": [{"name": "ok", "kind": "prompt", "text": "hi"},
                                                                   {"name": "bad", "kind": "shell", "text": "x"}]}))
    (tmp_path / "presets.json").write_text(json.dumps({"presets": {}}))
    gw = FakeGateway()
    bridge = Bridge(Store(gw, claude_dir=world, own_tty="ttys009"), gw, library_path=str(tmp_path / "library.json"),
                    presets_path=str(tmp_path / "presets.json"))
    assert [e["name"] for e in bridge.library_view()["entries"]] == ["ok"] and bridge.presets_view()["presets"] == []
    notices = [n["message"] for n in bridge.state({})["notices"]]
    assert any("kind must be prompt or command" in n for n in notices) and any("no preset list" in n for n in notices)


# ---------------------------------------------------------------- chain templates
def test_a_chain_template_keeps_only_its_steps(tmp_path):
    lib = Library(str(tmp_path / "library.json"))
    starter = next(e for e in lib.entries if e.kind == "chain")
    assert [s["agent"] for s in starter.steps] == ["codex", "claude", "codex"] and [s["after"] for s in starter.steps] == [-1, 0, 1]
    assert starter.params == [("area", "the uncommitted changes")]
    saved, why = lib.put({"name": "Plan then build", "kind": "chain", "steps": [
        {"agent": "codex", "text": "Plan {{feature}}. Don't change any files.", "approved": "x", "sid": "abc"},
        {"agent": "claude", "text": "Build the plan attached below.", "after": 7, "input": "an old answer"}]})
    assert not why and saved.steps == [{"agent": "codex", "text": "Plan {{feature}}. Don't change any files.", "after": -1},
                                       {"agent": "claude", "text": "Build the plan attached below.", "after": 0}]
    again = Library(str(tmp_path / "library.json"))                         # survives a reload, and the others too
    assert again.find(saved.id).steps == saved.steps and len(again.entries) == len(lib.entries)
    steps, missing, _ = again.chain_steps(saved.id, {})
    assert missing == ["feature"]
    steps, missing, _ = again.chain_steps(saved.id, {"feature": "CSV export"})
    assert not missing and steps[0]["text"] == "Plan CSV export. Don't change any files."
    assert lib.put({"name": "One step", "kind": "chain", "steps": [{"agent": "codex", "text": "x"}]})[1].startswith("“One step”: a chain needs")


def test_launching_a_template_makes_fresh_unapproved_cards(tmp_path, monkeypatch):
    from test_agent import World
    from terminall.agent import drafts
    world = World(tmp_path / "w", monkeypatch)
    chat = world.chat()
    steps = [dict(s, text=render(s["text"], {})[0]) for s in library.REVIEW_CHAIN]
    root = world.roots["terminall"]
    assert chat.launch_chain(steps, root, "From the library: review") == {"cards": 3}
    cards = sorted(chat.cards, key=lambda c: c.step)
    assert [c.agent for c in cards] == ["codex", "claude", "codex"] and [c.step for c in cards] == [1, 2, 3]
    assert cards[0].target is None and "No Codex session is open in terminall" in cards[0].note   # no Codex there
    assert cards[1].target.agent == "claude" and cards[1].state == drafts.WAITING
    assert all(c.chain_mode == "" and not c.approved for c in cards)
    chat.launch_chain(steps, root, "again")
    assert len(chat.cards) == 6 and len({c.id for c in chat.cards}) == 6 and len({c.chain for c in chat.cards}) == 2
    assert chat.launch_chain(steps, "/nowhere", "x")["error"].startswith("That project isn't open")


def test_a_chain_never_goes_into_the_message_field():
    from terminall.demo import build_demo, remove_demo_files
    store, gw = build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)
        chain = next(e for e in bridge.library_view()["entries"] if e["kind"] == "chain")
        for row in ("term:ttys004", "00000000-0000-4000-8000-000000000003"):           # a terminal, a Claude session
            assert "doesn't go into the message field" in bridge.library_stage(chain["id"], {}, row)["error"]
        assert "error" in bridge.library_preview(chain["id"], {})
    finally:
        remove_demo_files()
