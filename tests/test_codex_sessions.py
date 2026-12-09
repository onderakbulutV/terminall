"""Codex rows in the store: which process runs which thread, their status, and keeping Codex out of
Claude's own totals. Everything is synthetic: a temporary Codex folder and a fake process table."""
import json
import os
import time

import pytest

from terminall import store as store_module, terminals
from terminall.answering import DOWN, UP, Answerer
from terminall.claude.session import RAW_BUSY, RAW_IDLE, RAW_WAITING
from terminall.codex import sessions as codex
from terminall.codex.questions import parse_codex_question
from terminall.store import Store

from conftest import FakeGateway
from test_codex_rollout import PAGINATED
from test_codex_questions import EDITS, NETWORK, PERMISSIONS, QUESTION, TWO_QUESTIONS, TYPED
from test_questions import CODEX_APPROVAL, CODEX_IDLE

T1 = "00000000-0000-7000-8000-00000000aaa1"
T2 = "00000000-0000-7000-8000-00000000aaa2"


class CodexGateway(FakeGateway):
    def __init__(self, screens=None):
        super().__init__()
        self.screens = screens or {}

    def read_tabs(self, ttys):
        return {t: ("", "", self.screens.get(t, "")) for t in ttys}


def write_rollout(home, tid, lines, cwd="/tmp/proj", attached=None):
    folder = home / "sessions" / "2026" / "12" / "02"
    folder.mkdir(parents=True, exist_ok=True)
    text = "\n".join(lines).replace('"t-1"', f'"{tid}"').replace("/tmp/proj", cwd)
    (folder / f"rollout-2026-12-02T13-10-53-{tid}.jsonl").write_text(text + "\n")
    refs = home / "tui-thread-reference-capabilities"
    refs.mkdir(exist_ok=True)
    (refs / tid).touch()
    t = attached or time.time()
    os.utime(refs / tid, (t, t))


def make_store(tmp_path, monkeypatch, procs, screens=None, cwds=None):
    """procs: [(pid, tty, age in seconds, args)]. Codex's folder is tmp_path / "codex"."""
    claude = tmp_path / "claude"
    (claude / "sessions").mkdir(parents=True, exist_ok=True)
    (claude / "projects").mkdir(exist_ok=True)
    table = {}
    for pid, tty, age, args in procs:
        table.setdefault(tty, []).append(dict(pid=pid, pgid=pid, tpgid=pid, sec=age, args=args, name="codex"))
    monkeypatch.setattr(store_module, "tty_process_table", lambda: table)
    monkeypatch.setattr(store_module, "working_dirs", lambda pids: {p: (cwds or {}).get(p, "/tmp/proj") for p in pids})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [])
    gw = CodexGateway(screens)
    store = Store(gw, claude_dir=str(claude), own_tty="ttys009", codex_home=str(tmp_path / "codex"))
    store.refresh()
    return store, gw


@pytest.fixture
def home(tmp_path):
    h = tmp_path / "codex"
    h.mkdir()
    return h


def test_a_codex_process_gets_its_thread(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED)
    (home / "session_index.jsonl").write_text(json.dumps({"id": T1, "thread_name": "Fix the login bug"}) + "\n")
    store, _ = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, "codex")])
    s = store.find_session("codex:4100")
    assert (s.agent, s.live, s.tty, s.status, s.name, s.title) == ("codex", True, "ttys007", RAW_IDLE,
                                                                   "fix-the-login-bug", "Fix the login bug")
    assert s.main.thread_id == T1 and s.context() == (29980, 400000)
    assert store.codex_limits["primary"].used_percent == 12.0


def test_status_follows_the_turn_and_the_screen(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED[:7])                     # a turn has started, a command is pending
    store, gw = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, "codex")])
    s = store.find_session("codex:4100")
    assert s.status == RAW_BUSY and s.activity()[1].endswith("pytest -q tests/test_login.py")
    gw.screens["ttys007"] = CODEX_APPROVAL                    # Codex asks before running it
    store.request_terminal_rescan()
    store.refresh()
    s = store.find_session("codex:4100")
    assert s.status == RAW_WAITING and store.find_question("codex:4100").rows[0].label == "Yes, proceed (y)"
    step = Answerer(store, gw).answer(s, store.find_question("codex:4100"), 0)
    assert step.work is not None and gw.calls == []          # its command approval can be answered (test_answering.py)


def test_a_thread_without_a_process_is_closed(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED)
    store, _ = make_store(tmp_path, monkeypatch, [])
    s = store.find_session(f"codex:{T1}")
    assert not s.live and s.status == "" and s.agent == "codex"
    assert store.find_session(f"codex:{T1}") in store.snapshot(include_closed=True)
    assert store.find_session(f"codex:{T1}") not in store.snapshot(include_closed=False)


def test_a_process_before_its_first_message_has_no_thread_yet(tmp_path, monkeypatch, home):
    store, _ = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 5, "codex")])
    s = store.find_session("codex:4100")
    assert s.live and s.main is None and s.name == "proj" and s.status == RAW_IDLE


def test_two_processes_in_one_folder(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED)
    write_rollout(home, T2, PAGINATED)
    (home / "session_index.jsonl").write_text(json.dumps({"id": T1, "thread_name": "One"}) + "\n"
                                              + json.dumps({"id": T2, "thread_name": "Two"}) + "\n")
    procs = [(4100, "ttys007", 60, "codex"), (4200, "ttys008", 60, "codex")]
    store, _ = make_store(tmp_path, monkeypatch, procs)
    assert store.find_session("codex:4100").main is None      # can't tell them apart: no guess
    assert store.find_session("codex:4200").main is None
    footer = "  GPT-6.2-Sol high · /tmp/proj · {}\n  ← for agents · ? for shortcuts\n"
    store, _ = make_store(tmp_path, monkeypatch, procs,
                          screens={"ttys007": footer.format("Two"), "ttys008": footer.format("One")})
    assert store.find_session("codex:4100").main.thread_id == T2
    assert store.find_session("codex:4200").main.thread_id == T1


def test_resume_names_the_thread(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED, attached=time.time() - 3600)   # opened long before this process
    store, _ = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, f"codex resume {T1}")])
    assert store.find_session("codex:4100").main.thread_id == T1


def test_codex_stays_out_of_claudes_totals(tmp_path, monkeypatch, home):
    write_rollout(home, T1, PAGINATED)
    store, _ = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, "codex")])
    assert store.usage_window is None and store.window_totals(0) == (0, 0) and store.format_issues == []


def test_without_a_codex_folder_nothing_is_read(tmp_path, monkeypatch):
    claude = tmp_path / "claude"
    (claude / "sessions").mkdir(parents=True)
    (claude / "projects").mkdir()
    monkeypatch.setattr(store_module, "tty_process_table", lambda: pytest.fail("Codex was scanned"))
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [])
    store = Store(FakeGateway(), claude_dir=str(claude))
    store.refresh()
    assert store.sessions == []


def test_codex_tabs_are_not_plain_terminals(monkeypatch):
    table = {"ttys007": [dict(pid=1, pgid=1, tpgid=2, sec=9, args="-zsh", name="zsh"),
                         dict(pid=2, pgid=2, tpgid=2, sec=5, args="codex", name="codex")]}
    monkeypatch.setattr(terminals.processes, "tty_process_table", lambda: table)
    assert terminals.scan_terminals(FakeGateway()) == []


def test_footer_title():
    screen = "› Ask Codex to do anything\n\n  GPT-6.2-Sol high · /tmp/proj · Plan the release · v2\n  ← for agents\n"
    assert codex.footer_title(screen, "/tmp/proj") == "Plan the release · v2"
    assert codex.footer_title("nothing here", "/tmp/proj") == ""
    home = os.path.expanduser("~")
    real = "  GPT-6.2-Sol high · ~/Projects/app · Plan the release\n"
    assert codex.footer_title(real, os.path.join(home, "Projects", "app")) == "Plan the release"
    short = "  GPT-6.2-Sol high · /private/tmp/…/scratch/app · Fix it\n"
    assert codex.footer_title(short, "/private/tmp/a/b/scratch/app") == "Fix it"
    assert codex.footer_title(short, "/private/tmp/a/b/other/app2") == ""


def test_nothing_is_typed_into_a_codex_menu(tmp_path, monkeypatch, home):
    from terminall.messaging import ClaudeMessenger
    write_rollout(home, T1, PAGINATED)                        # idle: the status doesn't know about the menu yet
    store, gw = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, "codex")])
    gw.screen = CODEX_APPROVAL                                 # read_screen: the menu appeared since the last scan
    m = ClaudeMessenger(store, gw, sleep=lambda s: None)
    out = m.submit(store.find_session("codex:4100"), "yes please").work()
    assert "menu is open" in out.message and out.restore_text == "yes please" and gw.calls == []
    gw.screens["ttys007"] = CODEX_APPROVAL                    # once the scan sees it, the row asks and Enter is refused
    store.request_terminal_rescan()
    store.refresh()
    step = m.submit(store.find_session("codex:4100"), "yes please")
    assert step.work is None and "answer it in its window" in step.notice.message


def test_expired_limits_are_not_shown():
    from terminall.codex.rollout import RateLimit, limits_summary
    now = time.time()
    limits = {"primary": RateLimit(40.0, 300, now - 60), "secondary": RateLimit(7.0, 10080, now + 86400)}
    assert limits_summary(limits, now, resets=False) == "week 7%"


def test_a_codex_row_without_history_draws(tmp_path, monkeypatch, home):
    import asyncio
    from terminall import viewmodel
    from terminall.tui.app import TerminallApp
    store, gw = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 5, "codex")])
    with store.lock:
        state = viewmodel.state(store, "codex:4100", False, True, True)
    assert state["details"]["title"] == "Details · Codex"
    assert [r["cells"]["kind"][0][0] for r in state["sessions"]["rows"]] == ["Codex"]
    assert viewmodel.replies(store, "codex:4100")["turns"] == []

    async def run():
        app = TerminallApp(store, gw)
        async with app.run_test() as pilot:
            await pilot.pause(0.5)
            assert app.selected == "codex:4100"
            await pilot.press("y")
            await pilot.pause(0.3)
    asyncio.run(run())


# ---------------------------------------------------------------- answering Codex's prompts
def asking_store(tmp_path, monkeypatch, home, screen=CODEX_APPROVAL, history=True):
    if history:
        write_rollout(home, T1, PAGINATED[:7])
    store, gw = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 60, "codex")])
    gw.screens["ttys007"] = screen
    gw.screen = screen                                          # what read_screen gives right before answering
    store.request_terminal_rescan()
    store.refresh()
    return store, gw, store.find_session("codex:4100"), store.find_question("codex:4100")


def answered(store, gw, s, q, row, screen_now=None):
    """Sends `row` of `q`; screen_now: what the tab shows by the time the answer goes out."""
    step = Answerer(store, gw, sleep=lambda x: None).answer(s, q, row)
    assert step.work is not None and gw.calls == []                           # nothing until it is confirmed and run
    if screen_now is not None:
        gw.screens["ttys007"] = screen_now
    return step.work()


@pytest.mark.parametrize("screen, row, keys", [
    (CODEX_APPROVAL, 0, ""),                          # "Yes, proceed": Enter on the row it is on
    (CODEX_APPROVAL, 2, DOWN * 2),                    # "No, and tell Codex what to do differently"
    (EDITS, 0, ""), (EDITS, 2, DOWN * 2),
    (NETWORK, 0, ""), (NETWORK, 3, DOWN * 3),
    (QUESTION, 1, DOWN),                              # "Green"
])
def test_each_supported_codex_choice_sends_arrows_and_one_enter(tmp_path, monkeypatch, home, screen, row, keys):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, screen)
    assert s.status == RAW_WAITING
    out = answered(store, gw, s, q, row)
    assert gw.calls == [("type", "ttys007", keys)] and "still on screen" in out.message   # the fake screen stays


def test_the_arrows_count_from_where_codex_has_its_cursor_now(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)
    moved = QUESTION.replace("  › 1. Red", "    1. Red").replace("    3. Blue", "  › 3. Blue")
    answered(store, gw, s, q, 0, screen_now=moved)                           # moved in Codex's own window meanwhile
    assert gw.calls == [("type", "ttys007", UP * 2)]


@pytest.mark.parametrize("screen, row", [(CODEX_APPROVAL, 1), (QUESTION, 3)])
def test_a_choice_terminall_cant_pick_is_never_sent(tmp_path, monkeypatch, home, screen, row):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, screen)
    step = Answerer(store, gw).answer(s, q, row)       # "don't ask again", "None of the above"
    assert step.work is None and "/focus" in step.notice.message and gw.calls == []


@pytest.mark.parametrize("screen", [PERMISSIONS, TWO_QUESTIONS, TYPED])
def test_a_prompt_terminall_cant_answer_is_waiting_but_left_to_its_window(tmp_path, monkeypatch, home, screen):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, screen)
    assert s.status == RAW_WAITING and q is not None
    step = Answerer(store, gw).answer(s, q, 0)
    assert step.work is None and "/focus" in step.notice.message and gw.calls == []


def test_a_codex_prompt_without_history_can_be_answered(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION, history=False)
    assert s.main is None and s.status == RAW_WAITING
    answered(store, gw, s, q, 2)
    assert gw.calls == [("type", "ttys007", DOWN * 2)]


def test_a_changed_or_moved_codex_prompt_sends_nothing(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home)
    step = Answerer(store, gw, sleep=lambda x: None).answer(s, q, 0)
    gw.screens["ttys007"] = CODEX_APPROVAL.replace("example.com?", "example.org?")   # another command now
    assert "changed" in step.work().message and gw.calls == []
    gw.screens["ttys007"] = ""                                                 # the prompt is gone
    assert "changed" in step.work().message and gw.calls == []
    gw.screens["ttys007"] = CODEX_APPROVAL
    gw.foreground_claude = False                                               # the shell is in front, not codex
    assert "not in the foreground" in step.work().message and gw.calls == []
    gw.foreground_claude = True
    monkeypatch.setattr(store_module, "tty_process_table", lambda: {"ttys007": [dict(
        pid=4200, pgid=4200, tpgid=4200, sec=5, args="codex", name="codex")]})  # another codex in the same tab
    store.request_terminal_rescan()
    store.refresh()
    assert "closed" in step.work().message and gw.calls == []
    monkeypatch.setattr(store_module, "tty_process_table", lambda: {})         # the session closed
    store.request_terminal_rescan()
    store.refresh()
    assert "closed" in step.work().message and gw.calls == []


def test_a_second_confirmation_while_the_first_is_on_its_way_sends_nothing(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)
    seen = []
    answerer = Answerer(store, gw, sleep=lambda x: seen.append(second.work()))   # runs while the first is sending
    first, second = answerer.answer(s, q, 1), answerer.answer(s, q, 1)
    first.work()
    assert gw.calls == [("type", "ttys007", DOWN)] and "already on its way" in seen[0].message


def test_the_next_prompt_can_be_answered_while_the_first_answer_is_still_checked(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)
    following = QUESTION.replace("Which colour do you prefer?", "Which shape do you prefer?")
    nxt = parse_codex_question(following)
    seen = []

    def next_prompt_appears(_):                          # during the first answer's wait before its after-read
        if gw.screens["ttys007"] != following:
            gw.screens["ttys007"] = following
            seen.append(answerer.answer(s, nxt, 2).work())

    answerer = Answerer(store, gw, sleep=next_prompt_appears)
    answerer.answer(s, q, 1).work()
    assert gw.calls == [("type", "ttys007", DOWN), ("type", "ttys007", DOWN * 2)] and "3. Blue" in seen[0].message


def test_the_next_question_replaces_the_answered_one(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)
    following = QUESTION.replace("Which colour do you prefer?", "Which shape do you prefer?")
    out = answered(store, gw, s, q, 1, screen_now=QUESTION)
    gw.screens["ttys007"] = following                         # Codex asks again right after the answer
    store.refresh()                                           # the answer asked for a fresh read of the screen
    now = store.find_question("codex:4100")
    assert "still on screen" in out.message and now.context[1] == "Which shape do you prefer?"
    assert now.fingerprint != q.fingerprint
    gw.screens["ttys007"] = CODEX_IDLE                        # answered: Codex is back at its input box
    store.request_question_rescan()
    store.refresh()
    assert store.find_question("codex:4100") is None                      # the question goes at once,
    store.refresh()
    assert store.find_session("codex:4100").status != RAW_WAITING         # the row's status on the next refresh


def test_an_unreadable_tab_keeps_the_prompt_but_an_answer_needs_a_fresh_read(tmp_path, monkeypatch, home):
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)
    monkeypatch.setattr(gw, "read_tabs", lambda ttys: {})     # Terminal didn't answer this time
    store.request_terminal_rescan()
    store.request_question_rescan()
    store.refresh()
    assert store.find_session("codex:4100").status == RAW_WAITING and store.find_question("codex:4100") is not None
    step = Answerer(store, gw, sleep=lambda x: None).answer(store.find_session("codex:4100"), q, 1)
    assert "changed" in step.work().message and gw.calls == []


def test_the_window_shows_codex_choices_and_sends_only_pickable_ones(tmp_path, monkeypatch, home):
    from test_bridge import wait_until
    from terminall.desktop.bridge import Bridge
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, CODEX_APPROVAL)
    bridge = Bridge(store, gw)
    data = bridge.question("codex:4100")
    assert data["title"] == "Codex is asking · proj" and (data["agent"], data["kind"]) == ("codex", "command")
    assert [r["available"] for r in data["rows"]] == [True, False, True] and "from now on" in data["rows"][1]["note"]
    assert bridge.answer("codex:4100", data["fingerprint"], 1) == {"ok": True}   # refused with a notice: nothing typed
    assert gw.calls == []
    assert bridge.answer("codex:4100", data["fingerprint"], 2) == {"ok": True}
    wait_until(lambda: gw.calls == [("type", "ttys007", DOWN * 2)])
    gw.screens["ttys007"] = PERMISSIONS
    store.request_question_rescan()
    store.refresh()
    assert "/focus" in bridge.question("codex:4100")["error"]                     # nothing in it can be picked


def test_the_dashboard_answers_a_codex_question_and_skips_unpickable_rows(tmp_path, monkeypatch, home):
    from test_app import run, select, wait_for
    from terminall.tui.app import TerminallApp
    from terminall.tui.screens.answer import AnswerScreen
    store, gw, s, q = asking_store(tmp_path, monkeypatch, home, QUESTION)

    async def scenario(app, pilot):
        await select(app, pilot, "codex:4100")
        await pilot.press("q")
        await pilot.pause(0.2)
        assert isinstance(app.screen, AnswerScreen)
        assert app.screen.query_one("#abox").border_title == "Codex is asking · proj"
        await pilot.press("4", "enter", "enter")          # "None of the above": never armed
        await pilot.pause(0.2)
        assert gw.calls == []
        await pilot.press("2", "enter")
        await pilot.pause(0.2)
        assert gw.calls == []                             # the first Enter only arms it
        await pilot.press("enter")
        await wait_for(pilot, lambda: gw.calls == [("type", "ttys007", DOWN)])
        await pilot.press("enter", "enter")               # again while that answer is on its way: nothing more
        await pilot.pause(0.3)
        assert gw.calls == [("type", "ttys007", DOWN)]

    run(TerminallApp(store, gw), scenario)
