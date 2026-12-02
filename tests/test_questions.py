"""Questions Claude Code shows on screen: parsing (synthetic screens shaped like real ones), the keys
an answer sends, the safety checks before sending, and the answer view in the terminal dashboard."""
import json
import time

import pytest

from terminall import store as store_module
from terminall.answering import DOWN, PASTE_END, PASTE_START, UP, Answerer, answer_keys
from terminall.claude.questions import parse_question
from terminall.store import Store

from conftest import TERMINAL, FakeGateway

PERMISSION = """⏺ Bash(touch /tmp/project/hello.txt)
  ⎿  Waiting…

────────────────────────────────────────────────────────────────────────────────
 Bash command
 Create empty hello.txt file
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 │ touch /tmp/project/hello.txt
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to
      /tmp/project from this project
   3. No

 Esc to cancel · Tab to amend
───────────────────────────────────────────────────────── make-hello-file ─
"""

ASK = """❯ Ask me which colour I prefer
  and nothing else.

────────────────────────────────────────────────────────────────────────────────
 ☐ Colour

Which colour do you prefer?

❯ 1. Red
     The colour red
  2. Green
     The colour green
  3. Type something.
────────────────────────────────────────────────────────────────────────────────
  4. Chat about this

Enter to select · ↑/↓ to navigate · Esc to cancel
"""

MULTI = """────────────────────────────────────────────────────────────────────────────────
←  ☒ Fruit  ☐ Toppings  ✔ Submit  →

Which toppings?

❯ 1. [✔] Honey
         Honey topping
  2. [ ] Nuts
         Nuts topping
  3. [ ] Type something
     Submit
────────────────────────────────────────────────────────────────────────────────
  4. Chat about this

Enter to select · Tab/Arrow keys to navigate · Esc to cancel
"""

PLAN = """⏺ Updated plan
  ⎿  /plan to preview

────────────────────────────────────────────────────────────────────────────────
 Ready to code?

 Here is Claude's plan:
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 1. Append the line to notes.txt.
 2. Check the file ends with it.
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌

────────────────────────────────────────────────────────────────────────────────
 Claude has written up a plan and is ready to execute. Would you like to
 proceed?

   1. Yes, and use auto mode
 ❯ 2. Yes, manually approve edits
   3. Tell Claude what to change
      shift+tab to approve with this feedback

 ctrl+g to edit in Vim · plan.md
"""

OLD_MENU_ABOVE_INPUT = """ Do you want to proceed?
 ❯ 1. Yes
   2. No

⏺ Done.

────────────────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────────────────
  ⏵⏵ auto mode on (shift+tab to cycle)
"""

CODEX_APPROVAL = """› Run the request and reply with the status code.

• Running curl -sI https://example.com

  Would you like to run the following command?

  Environment: local

  Reason: Do you want to allow curl to reach example.com?

  $ curl -sI https://example.com

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with `curl -sI https://example.com` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
"""

CODEX_IDLE = """• Here is the plan:
  1. Read the file
  2. Fix it

› Ask Codex to do anything

  GPT-6.2-Sol high · /tmp/proj · Fix the bug
  ← for agents · ? for shortcuts
"""

TRUST = """ Quick safety check: Is this a project you created or one you trust?

 ❯ No, exit
   Yes, I trust this folder

 Enter to confirm · Esc to cancel
"""


# ---------------------------------------------------------------- parsing
def test_permission_prompt():
    q = parse_question(PERMISSION)
    assert [r.title for r in q.rows] == ["1. Yes", "2. Yes, and always allow access to", "3. No"]
    assert q.rows[1].detail == ["/tmp/project from this project"]
    assert q.cursor == 0 and q.hint == "Esc to cancel · Tab to amend"
    assert q.title == "Bash command" and q.prompt == "Do you want to proceed?"
    assert "│ touch /tmp/project/hello.txt" in q.context
    assert not any(r.takes_text for r in q.rows)


def test_ask_user_question_stops_at_the_box_and_keeps_rows_after_the_rule():
    q = parse_question(ASK)
    assert [r.title for r in q.rows] == ["1. Red", "2. Green", "3. Type something.", "4. Chat about this"]
    assert q.rows[0].detail == ["The colour red"]
    assert q.context == ["☐ Colour", "Which colour do you prefer?"]     # not the prompt above the box
    assert [r.takes_text for r in q.rows] == [False, False, True, False]


def test_multi_select_counts_the_unnumbered_submit_row():
    q = parse_question(MULTI)
    assert [r.title for r in q.rows] == ["1. [✔] Honey", "2. [ ] Nuts", "3. [ ] Type something", "Submit",
                                         "4. Chat about this"]
    assert answer_keys(q, 4) == DOWN * 4


def test_plan_steps_are_context_not_choices():
    q = parse_question(PLAN)
    assert [r.number for r in q.rows] == [1, 2, 3] and q.cursor == 1
    assert "1. Append the line to notes.txt." in q.context
    assert q.title == "Ready to code?" and q.rows[2].takes_text


def test_bullets_in_a_claude_plan_stay_in_the_question():
    plan = PLAN.replace(" 2. Check the file ends with it.", " • Check the file ends with it.")
    assert " • Check the file ends with it.".strip() in parse_question(plan).context


def test_codex_approval():
    q = parse_question(CODEX_APPROVAL)
    assert [r.number for r in q.rows] == [1, 2, 3] and q.cursor == 0
    assert q.title == "Would you like to run the following command?" and q.prompt == "$ curl -sI https://example.com"
    assert q.hint == "Press enter to confirm or esc to cancel"


@pytest.mark.parametrize("screen", [OLD_MENU_ABOVE_INPUT, TRUST, CODEX_IDLE, "", "just some text\n"])
def test_no_question(screen):
    assert parse_question(screen) is None


def test_fingerprint_ignores_the_cursor_but_not_the_choices():
    moved = PERMISSION.replace(" ❯ 1. Yes", "   1. Yes").replace("   3. No", " ❯ 3. No")
    assert parse_question(moved).fingerprint == parse_question(PERMISSION).fingerprint
    assert parse_question(moved).cursor == 2
    other = PERMISSION.replace("hello.txt", "other.txt")
    assert parse_question(other).fingerprint != parse_question(PERMISSION).fingerprint


# ---------------------------------------------------------------- keys
def test_keys_move_from_where_the_cursor_is():
    q = parse_question(PLAN)                     # ❯ on row 2
    assert answer_keys(q, 1) == ""               # the Enter alone picks it
    assert answer_keys(q, 0) == UP
    assert answer_keys(q, 2, "use printf\x1b[201~\x03 instead\n") == DOWN + PASTE_START + "use printf[201~ instead" + PASTE_END


# ---------------------------------------------------------------- answering
class ScreenGateway(FakeGateway):
    """A tab showing `screen`; after anything is typed it shows `after`."""

    def __init__(self, screen, after="", **kw):
        super().__init__(**kw)
        self.tab, self.after = screen, after

    def read_tabs(self, ttys):
        return {t: ("", "", self.tab) for t in ttys}

    def type_text(self, tty, text):
        self.tab = self.after
        return super().type_text(tty, text)


def waiting_world(tmp_path, monkeypatch, status="waiting"):
    sessions = tmp_path / "sessions"
    sessions.mkdir()
    (tmp_path / "projects").mkdir()
    (sessions / "4242.json").write_text(json.dumps(dict(
        pid=4242, sessionId="s-1", cwd="/tmp", name="demo", status=status,
        startedAt=int((time.time() - 60) * 1000), statusUpdatedAt=int(time.time() * 1000))))
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("ttys001", "claude")})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(TERMINAL)])
    return str(tmp_path)


def make(tmp_path, monkeypatch, gw, status="waiting"):
    store = Store(gw, claude_dir=waiting_world(tmp_path, monkeypatch, status), own_tty="ttys009")
    store.refresh()
    return store, Answerer(store, gw, sleep=lambda s: None)


def test_store_reads_the_question_of_a_waiting_session_only(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION)
    store, _ = make(tmp_path, monkeypatch, gw)
    assert store.find_question("s-1").prompt == "Do you want to proceed?"
    (tmp_path / "b").mkdir()
    store2, _ = make(tmp_path / "b", monkeypatch, ScreenGateway(PERMISSION), status="idle")
    assert store2.find_question("s-1") is None


def test_answer_moves_to_the_row_and_reports(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION, after="⏺ Done.\n")
    store, answerer = make(tmp_path, monkeypatch, gw)
    q = store.find_question("s-1")
    out = answerer.answer(store.find_session("s-1"), q, 2).work()
    assert gw.calls == [("type", "ttys001", DOWN * 2)]
    assert out.message == "↵ demo: answered “3. No”"
    assert [(x["kind"], x["text"]) for x in store.flow_extra] == [("answer", "3. No")]


def test_nothing_is_sent_when_the_question_changed(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION)
    store, answerer = make(tmp_path, monkeypatch, gw)
    q = store.find_question("s-1")
    gw.tab = PERMISSION.replace("hello.txt", "other.txt")
    out = answerer.answer(store.find_session("s-1"), q, 0).work()
    assert gw.calls == [] and "changed" in out.message


def test_arrows_count_from_the_cursor_at_send_time(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION)
    store, answerer = make(tmp_path, monkeypatch, gw)
    q = store.find_question("s-1")
    gw.tab = PERMISSION.replace(" ❯ 1. Yes", "   1. Yes").replace("   3. No", " ❯ 3. No")   # moved in Terminal
    answerer.answer(store.find_session("s-1"), q, 0).work()
    assert gw.calls == [("type", "ttys001", UP * 2)]


def test_refusals(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION, foreground_claude=False)
    store, answerer = make(tmp_path, monkeypatch, gw)
    q = store.find_question("s-1")
    assert "not in the foreground" in answerer.answer(store.find_session("s-1"), q, 0).work().message
    assert answerer.answer(None, q, 0).notice.severity == "error"
    s = store.find_session("s-1")
    s.status = "busy"
    assert "no longer waiting" in answerer.answer(s, q, 0).notice.message
    assert gw.calls == []


def test_a_text_row_needs_text(tmp_path, monkeypatch):
    gw = ScreenGateway(ASK)
    store, answerer = make(tmp_path, monkeypatch, gw)
    step = answerer.answer(store.find_session("s-1"), store.find_question("s-1"), 2, "  \x1b ")
    assert step.work is None and "needs your text" in step.notice.message and gw.calls == []


def test_a_tab_that_cant_be_read_keeps_its_question(tmp_path, monkeypatch):
    gw = ScreenGateway(PERMISSION)
    store, _ = make(tmp_path, monkeypatch, gw)
    gw.read_tabs = lambda ttys: {}                 # osascript failed
    store.request_question_rescan()
    store.refresh()
    assert store.find_question("s-1").prompt == "Do you want to proceed?"
    gw.read_tabs = lambda ttys: {t: ("", "", "⏺ Done.\n") for t in ttys}
    store.request_question_rescan()
    store.refresh()
    assert store.find_question("s-1") is None


def test_text_goes_only_with_a_row_that_takes_it(tmp_path, monkeypatch):
    gw = ScreenGateway(ASK, after="")
    store, answerer = make(tmp_path, monkeypatch, gw)
    q = store.find_question("s-1")
    answerer.answer(store.find_session("s-1"), q, 0, "ignored").work()
    gw.tab = ASK
    answerer.answer(store.find_session("s-1"), q, 2, "Purple").work()
    assert gw.calls == [("type", "ttys001", ""), ("type", "ttys001", DOWN * 2 + PASTE_START + "Purple" + PASTE_END)]


# ---------------------------------------------------------------- the terminal dashboard
def test_answer_view_needs_two_enters(tmp_path, monkeypatch):
    from test_app import run, select, wait_for
    from terminall.tui.app import TerminallApp
    from terminall.tui.screens.answer import AnswerScreen

    gw = ScreenGateway(PERMISSION, after="⏺ Done.\n")
    store, _ = make(tmp_path, monkeypatch, gw)

    async def scenario(app, pilot):
        await select(app, pilot, "s-1")
        await pilot.press("q")
        await pilot.pause(0.2)
        assert isinstance(app.screen, AnswerScreen)
        await pilot.press("3", "enter")
        await pilot.pause(0.2)
        assert gw.calls == []                       # the first Enter only arms it
        await pilot.press("enter")
        await wait_for(pilot, lambda: gw.calls == [("type", "ttys001", DOWN * 2)])

    run(TerminallApp(store, gw), scenario)


# ---------------------------------------------------------------- the desktop window's calls
def test_window_answers_by_fingerprint(tmp_path, monkeypatch):
    from test_bridge import wait_until
    from terminall.desktop.bridge import Bridge

    gw = ScreenGateway(PERMISSION, after="⏺ Done.\n")
    store, _ = make(tmp_path, monkeypatch, gw)
    bridge = Bridge(store, gw)
    data = bridge.question("s-1")
    assert [r["title"] for r in data["rows"]] == ["1. Yes", "2. Yes, and always allow access to", "3. No"]
    assert data["rows"][1]["detail"] == "/tmp/project from this project" and data["cursor"] == 0
    assert "changed" in bridge.answer("s-1", "stale", 0)["error"]
    assert bridge.answer("s-1", data["fingerprint"], True)["error"] == "No such choice"
    assert gw.calls == []
    assert bridge.answer("s-1", data["fingerprint"], 2) == {"ok": True}
    wait_until(lambda: gw.calls == [("type", "ttys001", DOWN * 2)])
    assert "isn't asking" in bridge.question("term:ttys005")["error"]
