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
    gw = FakeGateway(screen=CODEX_BOX.format("hello"), before=CODEX_BOX.format(""))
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
    gw, clock = FakeGateway(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format("")), Clock()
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
    assert gw.calls == [("command", "ttys005", "npm test")]    # at an idle prompt: in place of anything typed there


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


# ---------------------------------------------------------------- text already in the input box
@pytest.mark.parametrize("draft", ["half-written draft", "a draft that wraps\n  onto a second line", "[Pasted text #2 +40 lines]"])
def test_text_in_the_box_is_cleared_then_the_message_is_typed_alone(store, draft):
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format(draft))
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    out = m.submit(claude_session(), "hello").work()
    assert gw.calls == [("clear", "ttys001"), ("type", "ttys001", "hello")]     # nothing submitted, nothing added
    assert out.severity == "information" and "cleared first" in out.message and m.is_pending_for("s1")


@pytest.mark.parametrize("box", ["", 'Try "fix lint errors"', "Press up to edit queued messages", "1. Yes"])
def test_an_empty_box_a_hint_or_a_menu_is_never_cleared(store, box):
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format(box))
    ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert ("clear", "ttys001") not in gw.calls


def test_a_new_message_replaces_the_one_waiting_for_its_enter(store):
    gw = FakeGateway(screen=INPUT_BOX.format("second"), before=INPUT_BOX.format(""))
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    s = claude_session()
    m.submit(s, "first").work()
    assert m.pending.text == "first"
    gw.before, gw.calls = INPUT_BOX.format("first"), []       # what the next send finds in the box
    m.submit(s, "second").work()
    assert gw.calls == [("clear", "ttys001"), ("type", "ttys001", "second")]
    assert m.pending.text == "second"                          # not "first second"
    assert m.submit(s, "").work().message == "↵ demo: submitted"   # an empty send still only confirms
    assert gw.calls[2:] == [("type", "ttys001", "")]


def test_a_box_that_cant_be_cleared_keeps_the_message_and_types_nothing(store):
    class Partial(FakeGateway):
        def clear_input(self, tty):
            self.calls.append(("clear", tty))
            self.before = INPUT_BOX.format("half-")
            return True, "ok"
    gw = Partial(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format("half-written draft"))
    out = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert out.severity == "error" and "couldn't be cleared" in out.message and out.restore_text == "hello"
    assert gw.calls == [("clear", "ttys001"), ("clear", "ttys001")]     # again while it got shorter, then it stopped


def test_text_in_the_box_of_an_agent_not_in_front_is_left_alone(store):
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format("draft"), foreground_claude=False)
    out = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert out.restore_text == "hello" and "not in the foreground" in out.message and gw.calls == []


def test_a_message_that_cant_be_typed_after_the_clear_says_the_box_was_cleared(store):
    class NoTyping(FakeGateway):
        def type_text(self, tty, text):
            return False, "Terminal didn't answer"
    gw = NoTyping(before=INPUT_BOX.format("draft"))
    out = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert "was cleared" in out.message and out.restore_text == "hello" and out.severity == "error"


def test_a_suggestion_the_clear_leaves_needs_the_line_to_begin_with_the_message(store):
    class Suggestion(FakeGateway):
        def clear_input(self, tty):                     # deleting keys don't touch a suggestion
            self.calls.append(("clear", tty))
            return True, "ok"
    gw = Suggestion(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format("run the tests next"))
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    s = claude_session()
    m.submit(s, "hello").work()
    assert m.pending.strict and m.submit(s, "").work().message == "↵ demo: submitted"
    m.submit(s, "hello").work()
    gw.screen = INPUT_BOX.format("run the tests next hello")   # it was text after all, and stayed
    out = m.submit(s, "").work()
    assert "other text as well" in out.message and gw.calls[-1] == ("type", "ttys001", "hello")   # no Enter


def test_a_send_waits_while_another_is_reading_and_typing_into_a_box(store):
    import threading
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=INPUT_BOX.format(""))
    m = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP)
    work = m.submit(claude_session(), "hello").work
    with m.input_lock:                                 # a card is being typed into the session
        t = threading.Thread(target=work)
        t.start()
        t.join(0.3)
        assert t.is_alive() and gw.calls == []
    t.join(2)
    assert gw.calls == [("type", "ttys001", "hello")]


def test_a_command_goes_to_a_running_program_as_typed_text(store):
    gw = FakeGateway(tty_commands=["-zsh", "python3"])
    ok, _ = TerminalMessenger(store, gw, own_tty="ttys009").run("ttys005", "print(1)")
    assert ok and gw.calls == [("type", "ttys005", "print(1)")]      # nothing erased in a program's input


def test_the_clear_keys_erase_and_never_interrupt_or_submit():
    from terminall.system.terminal_app import CLEAR_COMMAND_LINE, CLEAR_INPUT
    assert CLEAR_COMMAND_LINE == "\x05\x15"
    assert set(CLEAR_INPUT) == {"\x0e", "\x05", "\x15", "\x7f"}       # no Ctrl+C, Ctrl+D, Esc or Enter
    assert len(CLEAR_INPUT) <= 40                                          # a longer burst wasn't applied


def test_a_draft_longer_than_the_clear_covers_is_left_alone(store):
    from terminall.messaging import CLEAR_PASSES
    from terminall.system.terminal_app import CLEAR_LINES
    most = CLEAR_LINES * CLEAR_PASSES
    box = "─────\n" + "\n".join(f"{'❯' if i == 0 else ' '} draft line {i}" for i in range(most + 1)) + "\n─────"
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=box)
    out = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert f"more than {most} lines" in out.message and out.restore_text == "hello" and gw.calls == []
    fits = "─────\n" + "\n".join(f"{'❯' if i == 0 else ' '} draft line {i}" for i in range(most)) + "\n─────"
    gw = FakeGateway(screen=INPUT_BOX.format("hello"), before=fits)
    ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert gw.calls[0] == ("clear", "ttys001")


def test_a_long_text_in_the_box_is_cleared_in_bursts_from_its_last_lines_then_the_message_is_typed(store):
    """An agent's step that wasn't submitted fills many lines. One burst of the clear keys erases the last
    CLEAR_LINES of them, so the first lines (all read_input_line looks at) stay the same for a while: the
    whole box is what tells that the clear is getting somewhere."""
    from terminall.system.terminal_app import CLEAR_LINES

    class Lines(FakeGateway):
        def __init__(self, n, **kw):
            super().__init__(**kw)
            self.left = n

        def box(self):
            return "─────\n" + "\n".join(f"{'❯' if i == 0 else ' '} step text line {i}" for i in range(self.left)) + "\n─────"

        def read_screen(self, tty):
            if not any(c[0] == "type" for c in self.calls):
                return self.box() if self.left else INPUT_BOX.format("")
            return self.screen

        def clear_input(self, tty):
            self.calls.append(("clear", tty))
            self.left = max(0, self.left - CLEAR_LINES)
            return True, "ok"
    gw = Lines(CLEAR_LINES * 2 + 5, screen=INPUT_BOX.format("hello"))
    out = ClaudeMessenger(store, gw, Clock(), sleep=NO_SLEEP).submit(claude_session(), "hello").work()
    assert gw.calls == [("clear", "ttys001")] * 3 + [("type", "ttys001", "hello")]
    assert out.severity == "information" and "cleared first" in out.message
