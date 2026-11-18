import pytest

from terminall.commands import Command, CommandRunner, Selection, parse_command
from terminall.messaging import Outcome

ROW = Selection(key="term:ttys005", name="⌨ api", tty="ttys005", folder="/tmp")


@pytest.fixture
def runner(store, gateway):
    return CommandRunner(store, gateway, own_tty="ttys009")


@pytest.mark.parametrize("raw, expected", [
    ("/help", Command("help")),
    ("help", Command("help")),
    ("/focus", Command("focus")),
    ("/close", Command("close")),
    ("/interrupt", Command("interrupt")),
    ("/restart", Command("restart")),
    ("/create terminal-session", Command("create", mode="terminal")),
    ("/create claude-session ~/proj --name api", Command("create", mode="claude", path="~/proj", title="api")),
    ("/create term '/tmp/a b' -n x", Command("create", mode="terminal", path="/tmp/a b", title="x")),
    ("/create term /tmp/a\\ b", Command("create", mode="terminal", path="/tmp/a b")),
])
def test_parses_commands(raw, expected):
    assert parse_command(raw) == expected


@pytest.mark.parametrize("raw, severity", [("/create", "warning"), ("/nope", "warning"), ("/create 'x", "error")])
def test_reports_bad_commands(raw, severity):
    result = parse_command(raw)
    assert isinstance(result, Outcome) and result.severity == severity


def test_create_opens_a_window_in_the_folder(runner, gateway, tmp_path):
    outcome = runner.run(f"/create terminal-session {tmp_path} --name api", ROW).work()
    assert gateway.calls == [("open", str(tmp_path), "terminal", "api")]
    assert outcome.select_tty == "ttys042"


def test_create_rejects_missing_folder(runner):
    step = runner.run("/create terminal-session /does/not/exist", ROW)
    assert step.work is None and "Folder not found" in step.notice.message


def test_window_commands_need_a_window_that_is_not_terminalls_own(runner, gateway):
    assert runner.run("/focus", Selection(key="s-1", name="old")).notice.severity == "warning"
    own = Selection(key="term:ttys009", name="me", tty="ttys009")
    for cmd in ("/focus", "/interrupt", "/close"):
        assert "own window" in runner.run(cmd, own).notice.message
    assert gateway.calls == []


def test_focus_and_interrupt_act_on_the_selected_window(runner, gateway):
    runner.run("/focus", ROW).work()
    assert runner.run("/interrupt", ROW).work().message == "⌃C sent to ⌨ api"
    assert gateway.calls == [("focus", "ttys005"), ("interrupt", "ttys005")]


def test_restart_only_asks_the_app_to_restart(runner, gateway):
    step = runner.run("/restart", ROW)
    assert step.notice.restart and step.work is None and gateway.calls == []


def test_close_needs_confirmation(runner, gateway):
    ask = runner.run("/close", ROW)
    assert ask.work is None and ask.notice.severity == "warning" and gateway.calls == []
    assert runner.confirm(ROW).work().message == "■ Closed ⌨ api (ttys005)"
    assert gateway.calls == [("close", "ttys005")]
    assert runner.confirm(ROW).work is None          # nothing pending any more


def test_close_is_cancelled_by_esc_or_a_new_selection(runner, gateway):
    runner.run("/close", ROW)
    assert "cancelled" in runner.cancel().message
    assert runner.confirm(ROW).work is None
    runner.run("/close", ROW)
    other = Selection(key="s-1", name="demo", tty="ttys001")
    assert "selection changed" in runner.confirm(other).notice.message
    assert gateway.calls == []
