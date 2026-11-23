"""Headless tests of the dashboard wiring, with synthetic sessions/terminals and a fake gateway."""
import asyncio
import json
import time

import pytest
from textual.widgets import Input

from terminall import store as store_module
from terminall.tui.app import TerminallApp
from terminall.tui.screens.diff import DiffScreen

from conftest import FakeGateway

TERMINAL = dict(tty="ttys005", idle=True, cmd="", label="api", title="", window="", cwd="/tmp", screen=[],
                known=True, last="", last_cmd="", run_sec=0, open_sec=60, fg_pid=None, shell_pid=1)


@pytest.fixture
def world(tmp_path, monkeypatch):
    """One live Claude session (ttys001) and one plain terminal (ttys005), all synthetic."""
    sessions = tmp_path / "sessions"
    sessions.mkdir()
    (tmp_path / "projects").mkdir()
    (sessions / "4242.json").write_text(json.dumps(dict(
        pid=4242, sessionId="s-1", cwd="/tmp", name="demo", status="idle",
        startedAt=int((time.time() - 60) * 1000), statusUpdatedAt=int(time.time() * 1000))))
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("ttys001", "claude")})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(TERMINAL)])
    return str(tmp_path)


def run(app, scenario):
    async def main():
        async with app.run_test(size=(140, 40)) as pilot:
            await pilot.pause(0.8)
            await scenario(app, pilot)
    asyncio.run(main())


async def wait_for(pilot, condition, timeout=5.0):
    """Background work (sends, refreshes) finishes on its own thread: poll instead of sleeping blindly."""
    for _ in range(int(timeout / 0.05)):
        if condition():
            return
        await pilot.pause(0.05)
    assert condition()


async def select(app, pilot, key):
    for _ in range(10):
        if app.selected == key:
            return
        await pilot.press("down")
    assert app.selected == key


def test_keys_do_one_thing_and_are_blocked_behind_open_views(store, gateway):
    async def scenario(app, pilot):
        state = lambda: (app.files_all, app.feed_all, app.include_closed)
        assert state() == (True, True, False)
        await pilot.press("t")
        assert state() == (False, True, False)
        await pilot.press("f")
        assert state() == (False, False, False)
        await pilot.press("d")
        await pilot.pause(0.3)
        assert isinstance(app.screen, DiffScreen)
        await pilot.press("a", "f", "i")          # main-screen keys must not fire behind the view
        assert state() == (False, False, False)
        await pilot.press("escape")
        await pilot.press("a")
        assert state() == (False, False, True)
        assert gateway.calls == []                # nothing was sent anywhere

    run(TerminallApp(store, gateway), scenario)


def test_terminal_row_runs_a_command_on_the_second_enter(world):
    from terminall.store import Store
    gw = FakeGateway()
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        await select(app, pilot, "term:ttys005")
        await pilot.press("i", *"ls", "enter")
        assert gw.calls == [] and app.terminal.is_pending_for("term:ttys005")
        await pilot.press("enter")
        await wait_for(pilot, lambda: gw.calls == [("type", "ttys005", "ls")])

        await pilot.press(*"pwd", "enter", "escape")        # Esc cancels a staged command
        await pilot.pause(0.2)
        assert not app.terminal.is_pending_for("term:ttys005")
        assert gw.calls == [("type", "ttys005", "ls")]

    run(app, scenario)


def test_failed_send_puts_the_text_back(world):
    from terminall.store import Store
    gw = FakeGateway(foreground_claude=False)        # claude not in front: sending must be refused
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        await select(app, pilot, "s-1")
        await pilot.press("i", *"hello", "enter")
        await wait_for(pilot, lambda: app.query_one("#cmd", Input).value == "hello")
        assert gw.calls == []

    run(app, scenario)


def test_create_selects_the_new_window(world):
    from terminall.store import Store
    gw = FakeGateway()
    gw.open_window = lambda path, mode="terminal", title="": (True, "ttys005")
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        await select(app, pilot, "s-1")
        await pilot.press("slash")
        app.query_one("#gcmd", Input).value = f"/create terminal-session {world}"
        await pilot.press("enter")
        await wait_for(pilot, lambda: app.selected == "term:ttys005")

    run(app, scenario)


def test_tab_completes_and_lists_several_matches(store, gateway):
    async def scenario(app, pilot):
        from terminall.tui.command_bar import CommandBar
        bar = app.query_one(CommandBar)
        field = app.query_one("#gcmd", Input)
        await pilot.press("slash", "c", "l", "tab")           # one match: filled in directly
        assert field.value == "/close" and not bar.menu_open
        field.value = "/cr"
        await pilot.press("tab")                              # two matches: common prefix + list
        assert field.value == "/create " and bar.menu_open
        await pilot.press("down", "enter")                    # Enter picks, it doesn't run anything
        assert field.value == "/create claude-session" and not bar.menu_open
        assert gateway.calls == []
        field.value = "/cr"
        await pilot.press("tab", "escape")                    # Esc closes the list and keeps the field
        assert not bar.menu_open and app.focused is field

    run(TerminallApp(store, gateway), scenario)


def test_rows_are_grouped_by_project(world, monkeypatch):
    from terminall.store import Store
    from terminall.tui.panels.sessions import SessionsTable
    other = dict(TERMINAL, tty="ttys006", label="docs", cwd="/var/alpha")
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(TERMINAL), dict(other)])
    gw = FakeGateway()
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        table = app.query_one(SessionsTable)
        await wait_for(pilot, lambda: len(table.keys) == 3)
        # "alpha" sorts before "tmp"; inside "tmp" the Claude session comes before its terminal
        assert table.keys == ["term:ttys006", "s-1", "term:ttys005"]
        cells = [str(table.get_cell(k, "project")) for k in table.keys]
        assert cells == ["alpha", "tmp", "  〃"]

    run(app, scenario)


def test_restart_command_quits_and_asks_for_a_restart(store, gateway):
    async def scenario(app, pilot):
        await pilot.press("slash", *"restart", "enter")
        await wait_for(pilot, lambda: app.restart_requested)
        assert gateway.calls == []

    app = TerminallApp(store, gateway)
    run(app, scenario)
    assert app.restart_requested and app.return_code is not None   # the app has exited


def test_selected_text_is_copied_to_the_clipboard(world):
    from textual import events
    from textual.selection import Selection
    from textual.widgets import Static
    from terminall.store import Store
    from terminall.tui.panels.details import DetailsPanel
    gw = FakeGateway()
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        await select(app, pilot, "s-1")
        text = app.query_one(DetailsPanel).query_one(Static)
        app.screen.selections = {text: Selection(None, None)}     # as if dragged over the whole panel
        app.screen.post_message(events.TextSelected())
        await wait_for(pilot, lambda: gw.clipboard)
        assert "demo" in gw.clipboard[0] and gw.calls == []

    run(app, scenario)


def test_a_multi_line_paste_keeps_every_line(world):
    from textual import events
    from terminall.store import Store
    gw = FakeGateway()
    app = TerminallApp(Store(gw, claude_dir=world, own_tty="ttys009"), gw)

    async def scenario(app, pilot):
        await select(app, pilot, "s-1")
        await pilot.press("i", *"see: ")
        field = app.query_one("#cmd", Input)
        field.post_message(events.Paste("first line\n  second line\r\n\nthird line\n"))
        await wait_for(pilot, lambda: field.value == "see: first line second line third line")
        assert gw.calls == []

    run(app, scenario)
