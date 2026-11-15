import pytest

from terminall.commands import Command, CommandRunner, parse_command
from terminall.messaging import Outcome


@pytest.mark.parametrize("raw, expected", [
    ("/help", Command("help")),
    ("help", Command("help")),
    ("/focus", Command("focus")),
    ("/create terminal-session", Command("create", mode="terminal")),
    ("/create claude-session ~/proj --name api", Command("create", mode="claude", path="~/proj", title="api")),
    ("/create term '/tmp/a b' -n x", Command("create", mode="terminal", path="/tmp/a b", title="x")),
])
def test_parses_commands(raw, expected):
    assert parse_command(raw) == expected


@pytest.mark.parametrize("raw, severity", [("/create", "warning"), ("/nope", "warning"), ("/create 'x", "error")])
def test_reports_bad_commands(raw, severity):
    result = parse_command(raw)
    assert isinstance(result, Outcome) and result.severity == severity


def test_create_opens_a_window_in_the_folder(store, gateway, tmp_path):
    step = CommandRunner(store, gateway).run(f"/create terminal-session {tmp_path} --name api", "/", None)
    outcome = step.work()
    assert gateway.calls == [("open", str(tmp_path), "terminal", "api")]
    assert outcome.select_tty == "ttys042"


def test_create_rejects_missing_folder(store, gateway):
    step = CommandRunner(store, gateway).run("/create terminal-session /does/not/exist", "/", None)
    assert step.work is None and "Folder not found" in step.notice.message


def test_focus_needs_a_window(store, gateway):
    assert CommandRunner(store, gateway).run("/focus", "/", None).notice.severity == "warning"
    CommandRunner(store, gateway).run("/focus", "/", "ttys003").work()
    assert gateway.calls == [("focus", "ttys003")]
