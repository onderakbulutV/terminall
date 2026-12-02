import time

import pytest

from terminall.claude.session import RAW_BUSY, RAW_WAITING, Session
from terminall.claude.transcript import Transcript
from terminall.messaging import ClaudeMessenger, TerminalMessenger, clean_command, input_line_has

from conftest import FakeGateway

INPUT_BOX = "─────\n❯ {}\n─────\n  ⏵⏵ auto mode on"
NO_SLEEP = lambda seconds: None


class Clock:
    def __init__(self):
        self.now = time.time()

    def __call__(self):
        return self.now


def claude_session(status=RAW_BUSY):
    return Session(sid="s1", name="demo", cwd="/tmp", live=True, status=status, pid=1, tty="ttys001",
                   started=0, status_since=0, main=Transcript("/dev/null"), agents=[])


# ---------------------------------------------------------------- pure helpers
def test_clean_command_is_single_line():
    assert clean_command("ls\n-la\t\x07 ") == "ls -la"


@pytest.mark.parametrize("screen, ok, reason", [
    (INPUT_BOX.format("fix the login bug"), True, ""),
    (INPUT_BOX.format(""), False, "input line is empty — the message may have already run"),
    ("Pick one\n❯ 1. Yes\n  2. No\nEnter to select", False, "a menu/prompt is open on screen"),
    (INPUT_BOX.format("something else"), False, "the input line holds different text"),
    ("no prompt here", False, "input line not found"),
])
def test_input_line_check(screen, ok, reason):
    assert input_line_has(screen, "fix the login bug") == (ok, reason)


@pytest.mark.parametrize("line", ["[Pasted text #1 +1 lines]", "[Pasted text #3]", "earlier words [Pasted text #2 +12 lines]"])
def test_a_long_text_shown_as_a_paste_pill_counts_as_waiting(line):
    # Claude Code shows a paste over 800 characters as a pill, never the text itself
    assert input_line_has(INPUT_BOX.format(line), "word " * 300) == (True, "")


def test_a_paste_pill_in_a_menu_is_not_the_input_line():
    screen = "─────\n❯ [Pasted text #1]\n─────\nPick one\n❯ 1. Yes\n  2. No"
    assert input_line_has(screen, "word " * 300) == (False, "a menu/prompt is open on screen")


def test_a_long_message_is_typed_then_submitted(store):
    text = "word " * 300
    gw = FakeGateway(screen=INPUT_BOX.format("[Pasted text #1 +1 lines]"))
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    s = claude_session()
    assert m.submit(s, text).work().message.startswith("→ demo: typed")
    assert m.submit(s, "").work().message == "↵ demo: submitted"
    assert gw.calls[-1] == ("type", "ttys001", "")


CODEX_BOX = "• Done.\n\n› {}\n\n  GPT-6.2-Sol high · /tmp/proj · Fix the login bug\n  ← for agents · ? for shortcuts"


@pytest.mark.parametrize("line, ok, reason", [
    ("fix the login bug", True, ""),
    ("[Pasted Content 1206 chars]", True, ""),
    ("Ask Codex to do anything", False, "input line is empty — the message may have already run"),
    ("something else", False, "the input line holds different text"),
])
def test_codex_input_line(line, ok, reason):
    # the footer repeats the thread title, which mustn't count as the message waiting on the input line
    assert input_line_has(CODEX_BOX.format(line), "fix the login bug") == (ok, reason)


def test_codex_session_is_typed_into_only_while_codex_is_in_front(store):
    gw = FakeGateway(screen=CODEX_BOX.format("hello"))
    calls = []
    gw.agent_in_foreground = lambda tty, agent: calls.append(agent) or True
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    s = claude_session()
    s.agent = "codex"
    assert m.submit(s, "hello").work().message.startswith("→ demo: typed")
    assert m.submit(s, "").work().message == "↵ demo: submitted"
    assert calls == ["codex", "codex"] and gw.calls[-1] == ("type", "ttys001", "")


# ---------------------------------------------------------------- Claude: two steps
def test_claude_message_is_typed_then_submitted(store):
    gw, clock = FakeGateway(screen=INPUT_BOX.format("hello")), Clock()
    m = ClaudeMessenger(store, gw, clock, sleep=NO_SLEEP)
    s = claude_session()

    first = m.submit(s, "hello")
    assert first.clear_input and first.work().message.startswith("→ demo: typed")
    assert gw.calls == [("type", "ttys001", "hello")] and m.is_pending_for("s1")

    second = m.submit(s, "")
    assert second.work().message == "↵ demo: submitted"
    assert gw.calls[-1] == ("type", "ttys001", "")     # a lone Enter
    assert not m.is_pending_for("s1")


def test_claude_enter_is_withheld_when_screen_does_not_show_the_text(store):
    gw = FakeGateway(screen="❯ 1. Allow\n  2. Deny")
    m = ClaudeMessenger(store, gw, sleep=NO_SLEEP)
    m.submit(claude_session(), "hello").work()
    outcome = m.submit(claude_session(), "").work()
    assert "a menu/prompt is open" in outcome.message
    assert gw.calls == [("type", "ttys001", "hello")]   # no Enter sent


def test_claude_refuses_when_claude_is_not_in_the_foreground(store):
    gw = FakeGateway(foreground_claude=False)
    outcome = ClaudeMessenger(store, gw, sleep=NO_SLEEP).submit(claude_session(), "rm -rf x").work()
    assert outcome.severity == "error" and outcome.restore_text == "rm -rf x"
    assert gw.calls == []


def test_claude_pending_text_expires(store):
    gw, clock = FakeGateway(screen=INPUT_BOX.format("hi")), Clock()
    m = ClaudeMessenger(store, gw, clock, sleep=NO_SLEEP)
    m.submit(claude_session(), "hi").work()
    clock.now += 121
    step = m.submit(claude_session(), "")
    assert step.work is None and "older than 2 minutes" in step.notice.message


def test_claude_prompt_state_needs_a_second_enter(store):
    gw = FakeGateway()
    m = ClaudeMessenger(store, gw, sleep=NO_SLEEP)
    s = claude_session(status=RAW_WAITING)
    assert m.submit(s, "yes").work is None              # first press only warns
    assert m.submit(s, "yes").work is not None          # repeated press sends


def test_short_message_submitted_on_the_first_enter_is_not_left_pending(store):
    gw = FakeGateway(screen=INPUT_BOX.format(""))       # input line empty right after typing
    m = ClaudeMessenger(store, gw, sleep=NO_SLEEP)
    outcome = m.submit(claude_session(), "hi").work()
    assert outcome.message.startswith("↵ demo: submitted right away")
    assert not m.is_pending_for("s1") and gw.calls == [("type", "ttys001", "hi")]


def test_second_enter_is_skipped_only_when_this_text_ran(store, tmp_path):
    from terminall.claude.transcript import Event
    gw, clock = FakeGateway(screen=INPUT_BOX.format("deploy it")), Clock()
    m = ClaudeMessenger(store, gw, clock, sleep=NO_SLEEP)
    s = claude_session()
    m.submit(s, "deploy it").work()
    s.main.events.append(Event(clock.now, "prompt", "something else", kind="prompt"))
    assert m.submit(s, "").work().message == "↵ demo: submitted"      # another prompt doesn't count
    m.submit(s, "deploy it").work()
    s.main.events.append(Event(clock.now, "prompt", "deploy it", kind="prompt"))
    step = m.submit(s, "")
    assert step.work is None and "already run" in step.notice.message


# ---------------------------------------------------------------- terminal: two steps
TERM = dict(tty="ttys005", label="api", idle=True, cmd="")


def test_terminal_command_is_staged_then_run(store):
    gw = FakeGateway()
    m = TerminalMessenger(store, gw, own_tty="ttys009")
    staged = m.submit("term:ttys005", TERM, "npm test")
    assert staged.work is None and staged.clear_input and gw.calls == []
    run = m.submit("term:ttys005", TERM, "")
    assert run.work().message == "⌘ ⌨ api: ran “npm test”"
    assert gw.calls == [("type", "ttys005", "npm test")]


@pytest.mark.parametrize("tty, commands, reason", [
    ("ttys009", ["-zsh"], "terminALL's own window"),
    ("ttys005", ["-zsh", "claude"], "Claude is now running"),
    ("ttys005", [], "no longer open"),
])
def test_terminal_refuses_unsafe_targets(store, tty, commands, reason):
    gw = FakeGateway(tty_commands=commands)
    ok, msg = TerminalMessenger(store, gw, own_tty="ttys009").run(tty, "ls")
    assert not ok and reason in msg and gw.calls == []


def test_a_long_paste_drawn_late_is_not_taken_as_submitted():
    """Codex can draw a long paste seconds after it was typed: until then its input box looks empty."""
    from terminall.messaging import ClaudeMessenger
    screens = iter(["› Ask Codex to do anything\n"] * 4 + ["› [Pasted Content 1200 chars]\n"])
    class Gw:
        def read_screen(self, tty):
            return next(screens, "› [Pasted Content 1200 chars]\n")
    m = ClaudeMessenger.__new__(ClaudeMessenger)
    m.gateway, m.sleep = Gw(), lambda s: None
    assert m._submitted_at_once("ttys002", "x" * 1200) is False
    screens = iter([])
    m.gateway = type("G", (), {"read_screen": lambda self, tty: "› Ask Codex to do anything\n"})()
    assert m._submitted_at_once("ttys002", "short message") is True
