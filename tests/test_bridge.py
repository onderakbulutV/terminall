"""The desktop page's calls into Python, with a fake gateway: nothing reaches a real terminal."""
import json
import os
import subprocess
import time
from types import SimpleNamespace

import pytest

from terminall.agent.runs import Runner
from terminall.changes import NO_DIFF, ChangedFile
from terminall.desktop import bridge as bridge_module
from terminall.desktop.bridge import Bridge
from terminall import store as store_module
from terminall.store import Store

from conftest import TERMINAL, FakeGateway


def wait_until(condition, timeout=5.0):
    """Sends finish on a background thread: poll instead of sleeping blindly."""
    for _ in range(int(timeout / 0.02)):
        if condition():
            return
        time.sleep(0.02)
    assert condition()


def bridge_for(world, gw=None, **kw):
    gw = gw or FakeGateway()
    store = Store(gw, claude_dir=world, own_tty="ttys009")
    store.refresh()
    kw.setdefault("runner", Runner({}))         # never the agents installed on this machine
    return Bridge(store, gw, **kw), gw


def test_only_the_page_calls_are_public():
    # pywebview hands every public attribute to the page; the store and gateway must stay out of reach
    assert sorted(n for n in dir(Bridge) if not n.startswith("_")) == [
        "agent_approve", "agent_approve_chain", "agent_approve_ready", "agent_delete_key", "agent_draft", "agent_edit", "agent_instructions", "agent_key_status",
        "agent_project", "agent_remove", "agent_remove_chain", "agent_run_answer", "agent_run_stop", "agent_save_key", "agent_target", "agent_tick",
        "agent_tools", "agent_type_delete", "agent_type_save", "agent_view", "agents_create", "agents_describe", "agents_mode", "agents_pause", "agents_plan", "agents_remove", "agents_reply", "agents_stop",
        "answer", "cancel", "change", "changes", "command", "compare_changes", "compare_replies", "complete",
        "library_delete", "library_launch_chain", "library_preview", "library_save", "library_stage", "library_view", "palette", "play_sound",
        "preset_delete", "preset_from_current", "preset_open", "preset_save", "presets_view", "question",
        "replies", "reply", "save_settings", "send", "session_tags", "session_tags_save", "settings", "state",
        "tag_assignments", "tag_create", "tag_delete", "tag_rename", "tags_view", "test_notification", "timeline",
        "voice_cancel", "voice_start", "voice_state", "voice_stop", "worktree_create", "worktree_open", "worktree_preview", "worktree_result"]


def test_terminal_command_runs_on_the_second_enter_and_esc_cancels(world):
    bridge, gw = bridge_for(world)
    assert bridge.send("term:ttys005", "ls") == {"clear": True}
    assert gw.calls == []
    assert bridge.state({"selected": "term:ttys005"})["fields"]["messagePending"]
    bridge.send("term:ttys005", "")
    wait_until(lambda: gw.calls == [("command", "ttys005", "ls")])

    bridge.send("term:ttys005", "pwd")
    bridge.cancel()
    assert not bridge.state({"selected": "term:ttys005"})["fields"]["messagePending"]
    assert gw.calls == [("command", "ttys005", "ls")]


def test_the_composer_is_told_where_a_message_goes_and_what_its_button_does(world):
    bridge, gw = bridge_for(world)
    f = bridge.state({"selected": "s-1"})["fields"]
    assert f["target"] == {"kind": "session", "name": "demo", "provider": "Claude", "tty": "ttys001",
                           "project": "tmp", "live": True}
    assert (f["action"], f["actionable"], f["note"], f["elsewhere"]) == ("Type into session", True, "", "")
    assert (f["commandAction"], f["commandPending"]) == ("Run", False)

    bridge.send("term:ttys005", "ls")                         # confirmed, waiting for its second Enter
    f = bridge.state({"selected": "term:ttys005"})["fields"]
    assert f["target"]["kind"] == "terminal" and f["target"]["name"] == "api"
    assert f["action"] == "Run" and f["messagePending"] and "“ls”" in f["note"]

    # another row: its own button, and a note that the text waits elsewhere; its Enter never runs that text
    f = bridge.state({"selected": "s-1"})["fields"]
    assert f["action"] == "Type into session" and not f["messagePending"] and "api" in f["elsewhere"]
    bridge.send("s-1", "")
    time.sleep(0.2)
    assert gw.calls == [] and bridge.state({"selected": "term:ttys005"})["fields"]["messagePending"]
    bridge.cancel()


def test_the_composer_shows_a_pending_close_as_its_command_button(world):
    bridge, gw = bridge_for(world)
    bridge.command("term:ttys005", "/close")
    f = bridge.state({"selected": "term:ttys005"})["fields"]
    assert f["commandPending"] and f["commandAction"] == "Confirm close" and "Close ⌨ api?" in f["commandNote"]
    # another row: its button doesn't offer to confirm, and an empty Enter there closes nothing
    f = bridge.state({"selected": "s-1"})["fields"]
    assert f["commandAction"] == "Run" and "select that row to confirm" in f["commandNote"]
    bridge.command("s-1", "")
    time.sleep(0.2)
    assert gw.calls == [] and not bridge.state({"selected": "term:ttys005"})["fields"]["commandPending"]

    bridge.command("term:ttys005", "/close")
    bridge.cancel()
    f = bridge.state({"selected": "term:ttys005"})["fields"]
    assert not f["commandPending"] and f["commandAction"] == "Run" and gw.calls == []


def test_the_project_picker_gets_each_repository_with_its_name_and_folder(world, monkeypatch):
    from terminall.agent import drafts
    bridge, _ = bridge_for(world)
    known = drafts.projects(bridge._store)
    twin = drafts.Project(known[0].name, "/elsewhere/" + known[0].name)          # another repository, same name
    monkeypatch.setattr(bridge_module.agent_drafts, "projects", lambda store: known + [twin])
    projects = bridge.library_view()["projects"]
    assert [(p["name"], p["path"]) for p in projects] == [(known[0].name, "/tmp"), (known[0].name, twin.root)]
    assert all(p["root"] and p["label"] == f"{p['name']} — {p['path']}" for p in projects)


def test_notices_are_handed_over_once(world):
    bridge, _ = bridge_for(world)
    bridge.command("s-1", "/help")
    first = bridge.state({"selected": "s-1"})["notices"]
    assert first and "Commands" in first[0]["message"]
    assert bridge.state({"selected": "s-1"})["notices"] == []


def test_commands_act_on_the_row_the_page_names(world):
    bridge, gw = bridge_for(world)
    bridge.command("term:ttys005", "/focus")
    wait_until(lambda: gw.calls == [("focus", "ttys005")])


def test_restart_asks_the_window_to_restart(world):
    asked = []
    bridge, gw = bridge_for(world, on_restart=lambda: asked.append(True))
    bridge.command("s-1", "/restart")
    assert asked == [True] and gw.calls == []


def test_values_from_the_page_are_not_trusted(world):
    bridge, gw = bridge_for(world)
    assert bridge.send(None, 42) == {"clear": False}            # no row, not a string: nothing happens
    bridge.command({"x": 1}, ["/close"])
    state = bridge.state({"selected": ["s-1"], "filesAll": "yes"})
    assert state["selected"] in {"s-1", "term:ttys005"} and gw.calls == []


def test_tab_completion_lists_commands(world):
    bridge, _ = bridge_for(world)
    values = [c["value"] for c in bridge.complete("s-1", "/cr")]
    assert values == ["/create terminal-session", "/create claude-session"]     # in COMMANDS order


def test_replies_of_a_terminal_explain_where_its_screen_is(world):
    bridge, _ = bridge_for(world)
    assert "Details panel" in bridge.replies("term:ttys005")["error"]
    assert bridge.replies("s-1")["title"] == "Replies · demo"


def test_changed_files_are_opened_by_key_never_by_path(world, tmp_path, monkeypatch):
    note = tmp_path / "note.txt"
    note.write_text("hello\n")
    files = [ChangedFile(root=None, rel=str(note), abs=str(note), badge="·", kind=NO_DIFF)]
    monkeypatch.setattr(bridge_module, "scope_for", lambda store, key, all_repos: ("demo", set(), []))
    monkeypatch.setattr(bridge_module, "collect_changes", lambda store, roots, edits: list(files))
    bridge, _ = bridge_for(world)

    first = bridge.changes("s-1", False)
    key = first["groups"][0]["folders"][0]["files"][0]["id"]
    assert bridge.change(key)["lines"] == [["src", None, 1, "hello"]]
    assert "error" in bridge.change(str(note))                     # a path from the page opens nothing
    assert "error" in bridge.change({"key": key})

    bridge.changes("s-1", True)
    assert "error" in bridge.change(key)                            # keys of an older list stop working


def test_settings_are_saved_cleaned_and_loaded_back(world, tmp_path):
    path = tmp_path / "config" / "desktop.json"
    bridge, _ = bridge_for(world, settings_path=str(path))
    first = bridge.settings()
    assert first["settings"]["layout"] == first["defaults"]["layout"] and not path.exists()

    layout = [{"id": "feed", "x": 0, "y": 0, "w": 12, "h": 6}, {"id": "sessions", "x": 0, "y": 6, "w": 12, "h": 6}]
    saved = bridge.save_settings({"layout": layout, "hidden_columns": {"sessions": ["model", "tty"]}, "extra": 1})
    assert saved["settings"]["layout"] == layout and "extra" not in saved["settings"]
    assert json.loads(path.read_text())["hidden_columns"]["sessions"] == ["tty", "model"]    # in table order

    again, _ = bridge_for(world, settings_path=str(path))
    assert again.settings()["settings"]["layout"] == layout


def test_without_a_path_settings_last_only_while_the_window_is_open(world):
    bridge, _ = bridge_for(world)
    bridge.save_settings({"layout": []})
    assert bridge.settings()["settings"]["layout"] == [] and bridge.settings()["savedTo"] == ""


def test_notification_settings_change_config_on_top_of_config_toml(world, tmp_path, monkeypatch):
    from terminall import config
    from terminall.desktop import settings
    base = settings.config_values()
    for attr in ("NOTIFY", "NOTIFY_SOUND", "STUCK_MINUTES", "CONTEXT_WARN_PERCENT"):
        monkeypatch.setattr(config, attr, getattr(config, attr))          # put the globals back afterwards
    path = tmp_path / "desktop.json"
    b, _ = bridge_for(world, settings_path=str(path), config_base=base)
    current = b.settings()
    assert [r["key"] for r in current["options"]["alerts"]][0] == "stuck_minutes"
    overrides = {"notifications": {"sound": "Ping", "enabled": base["notifications"]["enabled"]},
                 "alerts": {"stuck_minutes": 3}}
    saved = b.save_settings({**current["settings"], "overrides": overrides})
    # a value equal to config.toml's isn't kept, so a later edit of config.toml still reaches it
    assert saved["settings"]["overrides"] == {"notifications": {"sound": "Ping"}, "alerts": {"stuck_minutes": 3}}
    assert config.NOTIFY_SOUND == "Ping" and config.STUCK_MINUTES == 3
    assert json.loads(path.read_text())["overrides"]["alerts"] == {"stuck_minutes": 3}
    b.save_settings({**saved["settings"], "overrides": {"notifications": {}, "alerts": {}}})
    assert config.NOTIFY_SOUND == base["notifications"]["sound"] and config.STUCK_MINUTES == base["alerts"]["stuck_minutes"]


def test_no_notify_on_the_command_line_wins_over_the_window_but_keeps_its_setting(world, tmp_path, monkeypatch):
    from terminall import config
    from terminall.desktop import settings
    monkeypatch.setattr(config, "NOTIFY", config.NOTIFY)
    monkeypatch.setattr(config, "STUCK_MINUTES", config.STUCK_MINUTES)
    base = settings.config_values()
    base["notifications"]["enabled"] = True                            # config.toml: on
    path = tmp_path / "desktop.json"
    path.write_text(json.dumps({"overrides": {"notifications": {"enabled": False}}}))   # turned off in the window
    locked = {"notifications.enabled": False}                          # and --no-notify on this run
    b, _ = bridge_for(world, settings_path=str(path), config_base=base, locked=locked)
    assert config.NOTIFY is False
    row = next(r for r in b.settings()["options"]["notifications"] if r["key"] == "enabled")
    assert row["locked"] and row["lockedValue"] is False
    # saving something else during this run must not lose the window's own "off"
    b.save_settings({**b.settings()["settings"], "overrides": {**b.settings()["settings"]["overrides"],
                                                                "alerts": {"stuck_minutes": 4}}})
    assert json.loads(path.read_text())["overrides"]["notifications"] == {"enabled": False}
    # an "on" saved in the window doesn't beat --no-notify either
    path.write_text(json.dumps({"overrides": {"notifications": {"enabled": True}}}))
    bridge_for(world, settings_path=str(path), config_base=base, locked=locked)
    assert config.NOTIFY is False


def test_without_a_config_base_the_window_leaves_config_alone(world, tmp_path):
    from terminall import config
    path = tmp_path / "desktop.json"
    path.write_text(json.dumps({"overrides": {"alerts": {"stuck_minutes": 1}}}))
    before = config.STUCK_MINUTES
    b, _ = bridge_for(world, settings_path=str(path))
    assert config.STUCK_MINUTES == before and b.settings()["options"] == {}


def test_only_system_sounds_are_played(world, monkeypatch):
    from terminall.desktop import settings
    played = []
    monkeypatch.setattr(settings, "sounds", lambda: ["Glass"])
    monkeypatch.setattr(bridge_module.subprocess, "Popen", lambda cmd, **kw: played.append(cmd))
    b, _ = bridge_for(world)
    assert b.play_sound("Glass") and not b.play_sound("../../tmp/x") and not b.play_sound(["Glass"])
    assert played == [["/usr/bin/afplay", "/System/Library/Sounds/Glass.aiff"]]


def test_a_test_notification_goes_through_the_gateway(world):
    b, gw = bridge_for(world)
    assert b.test_notification() == {"sent": True, "reason": ""}
    assert gw.notifications[-1][0] == "terminALL · Test notification"


def test_the_page_changes_a_cards_session_among_the_open_ones():
    """--demo: acme-api has a Claude and a Codex session, so a card for it lists both and the page can switch
    between them; anything else the page sends is refused and changes nothing."""
    from terminall.demo import build_demo, remove_demo_files
    store, gw = build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)
        bridge.agent_draft("In acme-api add request logging.")
        wait_until(lambda: len(bridge.agent_view()["cards"]) == 1)
        card = bridge.agent_view()["cards"][0]
        assert card["target"] is None and card["sessionHint"] == "" and card["retargetable"]
        open_ones = [c for c in card["choices"] if not c["sid"].startswith("background:")]
        sids = {c["provider"]: c["sid"] for c in open_ones}
        assert set(sids) == {"Claude", "Codex"} and all(c["tty"] and c["folder"] for c in open_ones)
        # and a run without a window, for each agent
        assert sorted(c["sid"] for c in card["choices"] if c not in open_ones) == ["background:claude", "background:codex"]
        assert bridge.agent_target(card["id"], sids["Codex"]) == {"ok": True}
        now = bridge.agent_view()["cards"][0]
        assert now["target"]["sid"] == sids["Codex"] and now["target"]["available"] and now["approvable"]
        assert bridge.agent_target(card["id"], sids["Claude"]) == {"ok": True}
        assert bridge.agent_view()["cards"][0]["target"]["sid"] == sids["Claude"]
        for bad in ((card["id"], "codex:999999"), (card["id"], ["x"]), ("no-such-card", sids["Codex"]), (None, 7)):
            assert "error" in bridge.agent_target(*bad)
        assert bridge.agent_view()["cards"][0]["target"]["sid"] == sids["Claude"]
    finally:
        remove_demo_files()


def test_the_page_sees_a_demo_chain_move_from_ongoing_to_completed(monkeypatch):
    """--demo: a two-step chain approved to run automatically; the window's refresh (agent_tick) sends the
    second step, and once Claude's last turn is over the chain is listed once, as completed."""
    from terminall import demo
    from terminall.agent import chat as chat_module
    from terminall.agent import dispatch as dispatch_module
    monkeypatch.setattr(demo, "ANSWER_AFTER", 0.2)
    monkeypatch.setattr(demo, "CODEX_FINISHES_AFTER", 0)
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    monkeypatch.setattr(dispatch_module, "SETTLE_READS", (0.05,) * 3)
    monkeypatch.setattr(dispatch_module, "LATE_READS", ())
    store, gw = demo.build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)
        bridge.agent_draft("In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the "
                           "retry it recommends.")
        wait_until(lambda: len(bridge.agent_view()["chains"]) == 1)
        chain = bridge.agent_view()["chains"][0]
        assert chain["status"] == "ongoing" and chain["steps"] == 2 and chain["step"] == 1
        assert bridge.agent_approve_chain(chain["id"], "auto", bridge.agent_view()["cards"][0]["chainRevision"])["ok"]

        def tick():                                   # what the window does on every refresh
            store.refresh()
            bridge.agent_tick()
            return bridge.agent_view()
        wait_until(lambda: all(c["state"] == "delivered" for c in tick()["cards"]), timeout=15)
        wait_until(lambda: tick()["chains"][0]["status"] == "completed", timeout=10)
        chains = bridge.agent_view()["chains"]
        assert len(chains) == 1 and chains[0]["id"] == chain["id"] and chains[0]["cards"] == chain["cards"]
    finally:
        demo.remove_demo_files()


def test_the_page_runs_a_demo_agent_on_its_own_to_done(monkeypatch):
    """--demo: an agent created from the page's form, running on its own: the window's refresh (agent_tick)
    plans with the scripted supervisor, sends the step to the Claude session in mobile-app, reads its report,
    and the agent is done. Only the agent's own project and worker are used."""
    from terminall import demo
    from terminall.agent import chat as chat_module
    from terminall.agent import dispatch as dispatch_module
    monkeypatch.setattr(demo, "ANSWER_AFTER", 0.2)
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    monkeypatch.setattr(dispatch_module, "SETTLE_READS", (0.05,) * 3)
    monkeypatch.setattr(dispatch_module, "LATE_READS", ())
    store, gw = demo.build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)
        root = next(p["root"] for p in bridge.agent_view()["agentProjects"] if p["name"] == "mobile-app")
        form = {"name": "Retry", "goal": "Retry a 429 once", "criteria": ["The app retries a 429 once"],
                "projects": [root], "agents": ["claude"], "mode": "auto", "rounds": 2}
        assert "error" in bridge.agents_create(dict(form, projects=["/elsewhere"]))
        created = bridge.agents_create(form)
        assert created["ok"]

        def tick():
            store.refresh()
            bridge.agent_tick()
            return bridge.agent_view()["agents"][0]
        wait_until(lambda: tick()["state"] == "done", timeout=20)
        a = bridge.agent_view()["agents"][0]
        assert [m["type"] for m in a["messages"]] == ["note", "decision", "brief", "report", "decision"]
        assert a["criteriaMet"] == [{"criterion": "The app retries a 429 once", "met": True,
                                     "evidence": "Made the requested change (demo)."}]
        step = next(c for c in bridge.agent_view()["cards"] if c["owner"] == created["id"])
        assert step["project"] == "mobile-app" and step["state"] == "delivered"
        told = [n["message"] for n in bridge.state()["notices"] if n.get("title") == "Agent"]
        assert told[-1] == "[Retry] Made the requested change (demo)." and not any("step ready" in t for t in told)
        assert bridge.agents_remove(created["id"]) == {"ok": True, "removed": 1}
        assert bridge.agent_view()["agents"] == []
    finally:
        demo.remove_demo_files()


def test_the_page_runs_a_demo_product_manager_to_a_delivered_feature(monkeypatch):
    """--demo: a product manager in mobile-app, on its own. Its planner has no Codex window there, so it plans in
    the background (you allow the run's request); the plan is revised once, then the demo's Claude session
    builds it with the plan attached and tests it, and the feature is delivered on the agent's branch."""
    from terminall import demo
    from terminall.agent import chat as chat_module
    from terminall.agent import dispatch as dispatch_module
    from terminall.agent.runs import fake as fake_runs
    monkeypatch.setattr(demo, "ANSWER_AFTER", 0.2)
    monkeypatch.setattr(fake_runs, "DEMO_PACE", 0.05)
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    monkeypatch.setattr(dispatch_module, "SETTLE_READS", (0.05,) * 3)
    monkeypatch.setattr(dispatch_module, "LATE_READS", ())
    store, gw = demo.build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)
        view = bridge.agent_view()
        assert [k["id"] for k in view["agentTypes"]] == ["product-manager", "custom"]
        root = next(p["root"] for p in view["agentProjects"] if p["name"] == "mobile-app")
        created = bridge.agents_create({"kind": "product-manager", "name": "Retry", "goal": "Retry a 429 once",
                                        "criteria": [], "projects": [root], "mode": "auto"})
        assert created["ok"]

        def tick():
            store.refresh()
            bridge.agent_tick()
            v = bridge.agent_view()
            for c in v["cards"]:                      # you allow what a background run asks
                for a in c["approvals"]:
                    bridge.agent_run_answer(c["id"], a["id"], True)
            return v["agents"][0]
        wait_until(lambda: tick()["state"] == "done", timeout=30)
        a = bridge.agent_view()["agents"][0]
        reports = [m["body"]["slot"] for m in a["messages"] if m["type"] == "report"]
        assert reports == ["planner", "planner", "developer-1", "developer-1"]
        assert a["slots"][0]["session"].startswith("Codex · in the background") and a["slots"][2]["session"] == ""
        assert a["branch"] == "feature/retry" and "feature/retry" in a["note"] and a["plan"]["round"] == 2
        build = next(c for c in bridge.agent_view()["cards"] if c["owner"] == created["id"] and c["round"] == 3)
        assert build["slot"] == "developer-1" and not build["input"] and "Work on the branch feature/retry" in build["prompt"]
        # the plan's steps, written out for the developer (the demo planner's plan names src/api/client.ts)
        assert build["changes"][0].startswith("In src/api/client.ts") and "Plan (demo)" not in build["prompt"]
    finally:
        demo.remove_demo_files()


def test_the_page_keeps_agent_types_of_its_own(world, tmp_path):
    path = tmp_path / "agent-types.json"
    bridge, _ = bridge_for(world, agent_types_path=str(path))
    bridge._settings["agent"] = dict(bridge._settings.get("agent") or {}, enabled=True)
    t = {"name": "Reviewer", "instructions": "You are a reviewer.", "sub_agents": [{"label": "Reader", "worker": "codex"}],
         "checks": ["Reviewed"], "max_steps": 4}
    saved = bridge.agent_type_save(t)
    assert saved["ok"] and path.exists()
    assert [x["name"] for x in bridge.agent_view()["agentTypes"]] == ["Product manager", "Custom agent", "Reviewer"]
    assert "can't be changed" in bridge.agent_type_save(dict(t, id="product-manager"))["error"]
    assert "error" in bridge.agent_type_save("not a type") and "error" in bridge.agent_type_delete("custom")
    assert bridge.agent_type_delete(saved["id"]) == {"ok": True}
    assert len(bridge.agent_view()["agentTypes"]) == 2


def test_an_agent_needs_the_chat_on_and_an_ai_supervisor(world):
    bridge, _ = bridge_for(world)
    assert bridge.agents_create({"name": "x"})["error"].startswith("General Agent Chat is off")
    bridge._settings["agent"] = dict(bridge._settings.get("agent") or {}, enabled=True, provider="fake")
    assert bridge.agents_create({"name": "x"})["error"].startswith("An agent needs an AI supervisor")
    assert bridge.agent_view()["supervisor"] == ""
    for bad in (("no-such-agent", "hi"), (None, None)):
        assert "error" in bridge.agents_reply(*bad)
    assert "error" in bridge.agents_stop("no-such-agent") and "error" in bridge.agents_remove(7)


def test_a_draft_that_fails_unexpectedly_is_reported_under_its_own_id(monkeypatch):
    from terminall.demo import build_demo, remove_demo_files
    from terminall.agent import providers as providers_module
    store, gw = build_demo()
    try:
        store.refresh()
        bridge = Bridge(store, gw, agent_demo=True)

        def broken(self, request, names):
            raise RuntimeError("boom")
        monkeypatch.setattr(providers_module.FakeProvider, "plan", broken)
        r = bridge.agent_draft("In acme-api add request logging.")
        assert r["started"] and r["id"]
        wait_until(lambda: r["id"] in bridge.agent_view()["drafted"])
        view = bridge.agent_view()
        assert view["drafted"][r["id"]]["ok"] is False and "RuntimeError" in view["drafted"][r["id"]]["error"]
        assert not view["cards"] and not view["drafting"]
    finally:
        remove_demo_files()


# ---------------------------------------------------------------- the replies view's composer
def reply_bridge(world, gw=None):
    bridge, gw = bridge_for(world, gw)
    bridge._claude.sleep = lambda s: None          # no pauses between screen reads
    return bridge, gw


def notices(bridge):
    return bridge.state({})["notices"]


def test_the_replies_view_says_where_its_composer_sends(world):
    bridge, _ = reply_bridge(world)
    c = bridge.replies("s-1")["composer"]
    assert c["target"]["name"] == "demo" and c["target"]["tty"] == "ttys001"
    assert (c["action"], c["actionable"], c["pending"], c["sending"], c["note"]) == ("Type into session", True, False, False, "")
    assert "composer" not in bridge.replies("term:ttys005")              # terminals have no replies view


def test_a_reply_goes_to_the_viewed_session_and_waits_for_its_submit(world):
    bridge, gw = reply_bridge(world, FakeGateway(screen="❯ first line second line", before="❯ "))  # it stays in the box
    assert bridge.reply("s-1", "first line\nsecond line") == {"clear": True}
    wait_until(lambda: gw.calls)
    assert gw.calls == [("type", "ttys001", "first line second line")]    # one line, to the viewed session
    wait_until(lambda: bridge.replies("s-1")["composer"]["pending"])
    c = bridge.replies("s-1")["composer"]
    assert c["action"] == "Submit" and c["actionable"] and "waiting" in c["note"]
    assert all(n["origin"] == "s-1" for n in notices(bridge))
    bridge.reply("s-1", "")                                               # an empty send submits it
    wait_until(lambda: len(gw.calls) == 2)
    assert gw.calls[1] == ("type", "ttys001", "")


def test_a_reply_replaces_a_draft_left_in_the_sessions_box(world):
    bridge, gw = reply_bridge(world, FakeGateway(screen="❯ new words", before="❯ an old draft"))
    assert bridge.reply("s-1", "new words") == {"clear": True}
    wait_until(lambda: len(gw.calls) == 2)
    assert gw.calls == [("clear", "ttys001"), ("type", "ttys001", "new words")]
    wait_until(lambda: bridge.replies("s-1")["composer"]["pending"])
    assert any("cleared first" in n["message"] for n in notices(bridge))


def test_a_reply_that_cant_be_typed_comes_back_to_its_view(world):
    bridge, gw = reply_bridge(world, FakeGateway(foreground_claude=False))
    assert bridge.reply("s-1", "hello") == {"clear": True}
    got = []
    wait_until(lambda: got.extend(n for n in notices(bridge) if n["restore"]) or got)
    assert got[0]["restore"] == "hello" and got[0]["origin"] == "s-1" and gw.calls == []


def test_a_reply_never_replaces_or_submits_text_waiting_for_another_session(world):
    from terminall.messaging import _Pending
    bridge, gw = reply_bridge(world)
    bridge._claude.pending = _Pending("other-session", "ttys007", "other", "half typed", time.time())
    c = bridge.replies("s-1")["composer"]
    assert not c["actionable"] and "other's input box" in c["note"]
    for text in ("hello", ""):
        assert bridge.reply("s-1", text) == {"clear": False}
    time.sleep(0.1)
    assert gw.calls == [] and bridge._claude.pending.text == "half typed"
    assert "other's input box" in notices(bridge)[-1]["message"]


def test_a_reply_to_a_row_that_isnt_a_listed_session_sends_nothing(world):
    bridge, gw = reply_bridge(world)
    for key in ("gone", "term:ttys005", None, 7):
        assert bridge.reply(key, "ls") == {"clear": False}
    time.sleep(0.1)
    assert gw.calls == [] and "no longer listed" in notices(bridge)[-1]["message"]


def test_a_second_reply_waits_until_the_first_is_typed(world):
    import threading
    bridge, gw = reply_bridge(world)
    go = threading.Event()
    typed = gw.type_text

    def slow(tty, text):
        go.wait(5)
        return typed(tty, text)
    gw.type_text = slow
    assert bridge.reply("s-1", "one") == {"clear": True}
    c = bridge.replies("s-1")["composer"]
    assert c["sending"] and not c["actionable"]
    assert bridge.reply("s-1", "two") == {"clear": False}
    go.set()
    wait_until(lambda: not bridge.replies("s-1")["composer"]["sending"])
    assert [t for _, _, t in gw.calls] == ["one"]


def test_a_closed_session_keeps_its_replies_but_its_composer_cant_send(world, monkeypatch):
    from terminall import store as store_module
    bridge, gw = reply_bridge(world)
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {})           # its process is gone
    bridge._store.refresh()
    data = bridge.replies("s-1")
    assert data["title"] == "Replies · demo" and not data["composer"]["actionable"]
    assert "closed" in data["composer"]["note"]
    assert bridge.reply("s-1", "hello") == {"clear": False}
    time.sleep(0.1)
    assert gw.calls == []


# ---------------------------------------------------------------------- create worktree and open session

def _git(cwd, *args) -> str:
    return subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def wt_world(tmp_path, monkeypatch):
    """A terminal row (ttys005) whose folder is a Git checkout with uncommitted edits, in a folder whose name
    has a space. `terminals` is the list the store scans: empty it and the row is gone."""
    repo = tmp_path / "work" / "my app"
    repo.mkdir(parents=True)
    _git(repo, "init", "-q", "-b", "main")
    _git(repo, "config", "user.email", "test@example.com")
    _git(repo, "config", "user.name", "Test")
    _git(repo, "config", "commit.gpgsign", "false")
    (repo / "app.py").write_text("a = 1\n")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", "first")
    (repo / "app.py").write_text("a = 2  # not committed\n")
    claude = tmp_path / "claude"
    (claude / "sessions").mkdir(parents=True)
    (claude / "projects").mkdir()
    terminals = [dict(TERMINAL, cwd=str(repo))]
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(t) for t in terminals])
    return SimpleNamespace(claude=str(claude), repo=repo, terminals=terminals)


def _repo_state(repo) -> tuple:
    return (_git(repo, "for-each-ref", "--format=%(refname) %(objectname)"), _git(repo, "status", "--porcelain"),
            _git(repo, "worktree", "list", "--porcelain"), sorted(os.listdir(repo.parent)))


def _confirm(bridge, form, branch="feature/one", kind="codex", request="r1", key="term:ttys005", dest=None):
    p = form["preview"]
    return bridge.worktree_create(key, request, p["source"], p["base"], branch,
                                  dest or p["suggestedDestination"], kind)


def _done(bridge, request="r1") -> dict:
    wait_until(lambda: bridge.worktree_result(request).get("state") == "done", timeout=20)
    return bridge.worktree_result(request)


class FlakyLaunch(FakeGateway):
    """Opening a window fails the first time, then works."""
    def open_window(self, path, mode="terminal", title=""):
        self.calls.append(("open", path, mode, title))
        if sum(c[0] == "open" for c in self.calls) == 1:
            return False, "Terminal didn't answer."
        return True, "ttys042"


def test_worktree_preview_reads_the_row_checkout_and_changes_nothing(wt_world):
    bridge, gw = bridge_for(wt_world.claude)
    before = _repo_state(wt_world.repo)
    form = bridge.worktree_preview("term:ttys005")
    p = form["preview"]
    assert form["kind"] == "terminal" and form["key"] == "term:ttys005" and form["demo"] is False
    assert p["source"] == os.path.realpath(wt_world.repo) and p["base"] == _git(wt_world.repo, "rev-parse", "HEAD")
    assert p["branch"] == "main" and p["suggestedDestination"].endswith("/work/my app-worktree-1")
    assert [k for k, _ in form["kinds"]] == ["terminal", "claude", "codex"]
    assert _repo_state(wt_world.repo) == before and gw.calls == []
    assert bridge.worktree_preview("term:nothing")["error"]


def test_confirming_creates_the_worktree_and_opens_its_folder_once(wt_world):
    bridge, gw = bridge_for(wt_world.claude)
    form = bridge.worktree_preview("term:ttys005")
    assert _confirm(bridge, form) == {"started": True, "request": "r1"}
    job = _done(bridge)
    path = job["result"]["path"]
    assert job["result"]["status"] == "created" and job["launch"] == {"ok": True, "tty": "ttys042"}
    assert gw.calls == [("open", path, "codex", "")]
    assert _git(path, "symbolic-ref", "--short", "HEAD") == "feature/one"
    assert _git(path, "rev-parse", "HEAD") == form["preview"]["base"]
    assert (wt_world.repo / "app.py").read_text() == "a = 2  # not committed\n"      # the source keeps its edits
    assert _git(wt_world.repo, "symbolic-ref", "--short", "HEAD") == "main"
    assert bridge._select_tty[0] == "ttys042"                                           # the new row gets selected
    assert bridge.worktree_open("r1")["error"]                                          # already open: no second window
    assert len(gw.calls) == 1


def test_a_rejected_creation_opens_no_terminal(wt_world):
    bridge, gw = bridge_for(wt_world.claude)
    form = bridge.worktree_preview("term:ttys005")
    _git(wt_world.repo, "branch", "taken")
    _confirm(bridge, form, branch="taken")
    job = _done(bridge)
    assert job["result"]["status"] == "rejected" and "already exists" in job["result"]["errors"]["branch"]
    assert job["launch"] is None and gw.calls == []
    assert bridge.worktree_open("r1")["error"]                                          # nothing to open
    assert gw.calls == []
    assert bridge.worktree_create("term:ttys005", "r2", "", "", "b", "/x", "zsh")["error"]  # not a session type


def test_after_a_failed_launch_retrying_opens_the_same_folder_and_creates_nothing_more(wt_world):
    bridge, gw = bridge_for(wt_world.claude, FlakyLaunch())
    form = bridge.worktree_preview("term:ttys005")
    _confirm(bridge, form, kind="claude")
    job = _done(bridge)
    path = job["result"]["path"]
    assert job["result"]["status"] == "created" and job["launch"] == {"ok": False, "error": "Terminal didn't answer."}
    worktrees_before = _git(wt_world.repo, "worktree", "list", "--porcelain")
    assert bridge.worktree_open("r1") == {"started": True, "request": "r1"}
    job = _done(bridge)
    assert job["launch"] == {"ok": True, "tty": "ttys042"}
    assert gw.calls == [("open", path, "claude", ""), ("open", path, "claude", "")]
    assert _git(wt_world.repo, "worktree", "list", "--porcelain") == worktrees_before
    assert _git(wt_world.repo, "worktree", "list", "--porcelain").count("worktree ") == 2


def test_a_form_whose_row_is_gone_or_moved_creates_nothing(wt_world):
    bridge, gw = bridge_for(wt_world.claude)
    form = bridge.worktree_preview("term:ttys005")
    before = _repo_state(wt_world.repo)
    # the row now sits in another checkout: the form's source no longer matches it
    other = wt_world.repo.parent / "other"
    other.mkdir()
    _git(other, "init", "-q", "-b", "main")
    _git(other, "-c", "user.email=t@e", "-c", "user.name=T", "commit", "-q", "--allow-empty", "-m", "x")
    wt_world.terminals[0]["cwd"] = str(other)
    bridge._store.request_terminal_rescan()
    bridge._store.refresh()
    _confirm(bridge, form, request="moved")
    job = _done(bridge, "moved")
    assert job["result"]["status"] == "rejected" and "no longer in the checkout" in job["result"]["message"]
    # the row is gone altogether
    wt_world.terminals.clear()
    bridge._store.request_terminal_rescan()
    bridge._store.refresh()
    _confirm(bridge, form, request="gone")
    job = _done(bridge, "gone")
    assert job["result"]["status"] == "rejected" and "no longer listed" in job["result"]["message"]
    assert gw.calls == [] and _repo_state(wt_world.repo)[:3] == before[:3]
    assert not os.path.exists(form["preview"]["suggestedDestination"])


def test_confirming_twice_creates_and_opens_once(wt_world):
    bridge, gw = bridge_for(wt_world.claude)
    form = bridge.worktree_preview("term:ttys005")
    assert _confirm(bridge, form)["started"] is True
    assert _confirm(bridge, form) == {"started": False, "request": "r1"}          # the same confirmation again
    job = _done(bridge)
    assert job["result"]["status"] == "created"
    assert _confirm(bridge, form) == {"started": False, "request": "r1"}          # and once it is done
    # a new confirmation of the same form: Git's branch is now taken, so it is refused and opens nothing
    _confirm(bridge, form, request="r2")
    assert _done(bridge, "r2")["result"]["status"] == "rejected"
    assert len(gw.calls) == 1
    assert _git(wt_world.repo, "worktree", "list", "--porcelain").count("worktree ") == 2


def test_the_demo_shows_the_form_and_a_result_without_git_or_a_terminal(wt_world):
    bridge, gw = bridge_for(wt_world.claude, agent_demo=True)
    before = _repo_state(wt_world.repo)
    form = bridge.worktree_preview("term:ttys005")
    assert form["demo"] is True and form["preview"]["base"] != _git(wt_world.repo, "rev-parse", "HEAD")
    _confirm(bridge, form)
    job = _done(bridge)
    assert job["result"]["status"] == "created" and job["result"]["simulated"] is True
    assert job["launch"]["ok"] is True and job["launch"]["simulated"] is True
    assert gw.calls == [] and _repo_state(wt_world.repo) == before
    _confirm(bridge, form, branch="has space", request="r2")
    assert _done(bridge, "r2")["result"]["status"] == "rejected"


# ---------------------------------------------------------------------------- voice input
@pytest.fixture
def voice_bridge(world, tmp_path):
    """A bridge whose voice input is a fake recognizer; its recordings are closed after the test, so no
    timeout thread outlives it."""
    from test_voice import FakeBackend
    from terminall.desktop.voice import Voice
    made = []

    def make(**kw):
        backend = FakeBackend(**kw)
        v = Voice(backend)
        made.append(v)
        bridge, _ = bridge_for(world, voice=v, settings_path=str(tmp_path / "desktop.json"))
        return bridge, backend
    yield make
    for v in made:
        v.close()


def test_voice_records_through_the_bridge_and_only_returns_text(voice_bridge):
    bridge, backend = voice_bridge()
    rec = bridge.voice_start("en-US")
    assert set(rec) == {"id", "locale", "state", "level", "partial", "text", "message", "seconds", "maxSeconds"}
    assert rec["state"] == "idle" and json.loads(json.dumps(rec)) == rec
    wait_until(lambda: bridge.voice_state(rec["id"])["state"] == "listening")
    capture = backend.captures[0]
    capture.report("level", 0.5)
    capture.report("partial", "fix the")
    s = bridge.voice_state(rec["id"])
    assert (s["level"], s["partial"]) == (0.5, "fix the")
    assert bridge.voice_stop(rec["id"])["state"] == "transcribing" and not capture.mic_open
    capture.report("final", "fix the build")
    assert bridge.voice_state(rec["id"])["text"] == "fix the build"
    assert bridge._gateway.calls == []                         # nothing typed or sent anywhere
    assert bridge.state()["notices"] == []


def test_voice_uses_the_language_in_settings_and_refuses_others(voice_bridge):
    bridge, backend = voice_bridge()
    assert bridge.save_settings({**bridge.settings()["settings"], "voice_locale": "tr-TR"})["problems"] == []
    rid = bridge.voice_start()["id"]
    assert bridge.voice_state(rid)["locale"] == "tr-TR"
    assert bridge.voice_start(None)["locale"] == "tr-TR"            # not a string: the setting
    assert bridge.voice_start("fr-FR") == {"error": "Voice input works in English (en-US) and Turkish (tr-TR) only."}
    options = bridge.settings()["voice"]
    assert options == {"locales": [{"id": "en-US", "label": "English"}, {"id": "tr-TR", "label": "Turkish"}],
                       "modes": ["toggle", "push"]}


def test_voice_refuses_unknown_and_stale_ids(voice_bridge):
    bridge, backend = voice_bridge()
    old = bridge.voice_start("en-US")["id"]
    wait_until(lambda: bridge.voice_state(old)["state"] == "listening")
    new = bridge.voice_start("en-US")["id"]                       # replaces the first
    wait_until(lambda: bridge.voice_state(new)["state"] == "listening")
    assert bridge.voice_stop(old)["state"] == "cancelled" and backend.captures[1].mic_open
    assert bridge.voice_cancel(old)["state"] == "cancelled" and backend.captures[1].mic_open
    for rid in ("missing", "", None, 3, {"id": new}):
        for call in (bridge.voice_stop, bridge.voice_cancel, bridge.voice_state):
            assert set(call(rid)) == {"error"}
    assert backend.captures[1].mic_open


def test_voice_is_released_when_the_window_closes(voice_bridge):
    bridge, backend = voice_bridge()
    rid = bridge.voice_start("en-US")["id"]
    wait_until(lambda: bridge.voice_state(rid)["state"] == "listening")
    bridge._shutdown()
    assert backend.captures[0].cancelled and not backend.captures[0].mic_open
    assert "error" in bridge.voice_start("en-US")


def test_voice_permission_and_language_problems_come_back_as_states(voice_bridge):
    bridge, _ = voice_bridge(mic="denied")
    rid = bridge.voice_start("en-US")["id"]
    wait_until(lambda: bridge.voice_state(rid)["state"] == "denied")
    assert "System Settings › Privacy & Security › Microphone" in bridge.voice_state(rid)["message"]
    bridge, _ = voice_bridge(on_device=("en-US",))
    rid = bridge.voice_start("tr-TR")["id"]
    wait_until(lambda: bridge.voice_state(rid)["state"] == "unavailable")
    assert "Download Turkish under System Settings › Keyboard › Dictation" in bridge.voice_state(rid)["message"]


def test_a_bridge_without_voice_input_never_opens_a_microphone(world):
    bridge, _ = bridge_for(world)
    rid = bridge.voice_start("en-US")["id"]
    wait_until(lambda: bridge.voice_state(rid)["state"] == "unavailable")
