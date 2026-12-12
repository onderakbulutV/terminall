"""Background runs: each agent's protocol turned into the same events, a run's process life, and cards
that go to a run instead of a window. No real agent is started: adapters are fed messages by hand and
the process tests use a small Python script."""
import json
import os
import subprocess
import sys
import threading
import time

import pytest

from terminall.agent import drafts
from terminall.agent.drafts import ASKING, AWAITING, DELIVERED, FAILED, RUNNING, WAITING
from terminall.agent.inbox import Inbox
from terminall.agent.runs import (Activity, Approval, ClaudeRun, CodexRun, FakeRun, Finished, Message, Resolved,
                                  RunError, Runner, Started)
from terminall.agent.runs.base import ProcessRun, alive

from test_agent import REQUEST, World, cards_by_project
from test_bridge import wait_until


# ---------------------------------------------------------------------------- adapters
class Recorder:
    def __init__(self):
        self.events = []

    def __call__(self, event):
        self.events.append(event)

    def of(self, kind):
        return [e for e in self.events if isinstance(e, kind)]


def adapter(cls, root="/tmp"):
    events = Recorder()
    run = cls(root, events)
    run.sent = []
    run.send = run.sent.append
    run._end_process = lambda: None                 # no process behind it
    return run, events


def test_claude_messages_become_the_shared_events():
    run, ev = adapter(ClaudeRun)
    run.begin("Do it")
    assert run.sent[-1] == {"type": "user", "message": {"role": "user", "content": "Do it"}}
    run.handle({"type": "system", "subtype": "init", "session_id": "s-1"})
    run.handle({"type": "assistant", "message": {"content": [
        {"type": "text", "text": "Looking."},
        {"type": "tool_use", "name": "Bash", "input": {"command": "ls", "description": "List files"}}]}})
    run.handle({"type": "control_request", "request_id": "r1", "request": {
        "subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "npm test"}, "description": "Run tests"}})
    assert ev.of(Started) == [Started("s-1")] and ev.of(Message) == [Message("Looking.")]
    assert ev.of(Activity) == [Activity("Bash List files")]
    a = ev.of(Approval)[0]
    assert (a.id, a.kind, a.title) == ("r1", "Bash", "Run tests") and "npm test" in a.detail

    assert run.answer("r1", True) and not run.answer("r1", True)       # once
    assert run.sent[-1] == {"type": "control_response", "response": {"subtype": "success", "request_id": "r1",
                                                                     "response": {"behavior": "allow",
                                                                                  "updatedInput": {"command": "npm test"}}}}
    run.handle({"type": "control_request", "request_id": "r2", "request": {
        "subtype": "can_use_tool", "tool_name": "Edit",
        "input": {"file_path": "/p/a.py", "old_string": "x = 1", "new_string": "x = 2"}}})
    assert "- x = 1" in ev.of(Approval)[1].detail and "+ x = 2" in ev.of(Approval)[1].detail
    assert run.answer("r2", False)
    assert run.sent[-1]["response"]["response"]["behavior"] == "deny"
    assert ev.of(Resolved) == [Resolved("r1"), Resolved("r2")]

    run.handle({"type": "control_request", "request_id": "r3", "request": {"subtype": "hook_callback"}})
    assert run.sent[-1]["response"]["subtype"] == "error"                 # refused, never left waiting
    run.handle({"type": "result", "subtype": "success", "is_error": False, "result": " All done. "})
    assert ev.of(Finished) == [Finished(True, "All done.", "")]


def test_claude_keeps_running_while_a_task_it_started_in_the_background_works():
    run, ev = adapter(ClaudeRun)
    run.handle({"type": "system", "subtype": "init", "session_id": "s-1"})
    run.handle({"type": "system", "subtype": "background_tasks_changed", "tasks": [{"task_id": "b1"}]})
    run.handle({"type": "result", "subtype": "success", "is_error": False, "result": "It runs; I'll answer when done."})
    assert not ev.of(Finished) and "background task" in ev.of(Activity)[-1].text
    run.handle({"type": "system", "subtype": "background_tasks_changed", "tasks": []})
    run.handle({"type": "system", "subtype": "init", "session_id": "s-1"})        # its next turn: not a new run
    run.handle({"type": "result", "subtype": "success", "is_error": False, "result": "done"})
    assert ev.of(Finished) == [Finished(True, "done", "")] and ev.of(Started) == [Started("s-1")]


def test_a_failed_claude_turn_finishes_without_an_answer():
    run, ev = adapter(ClaudeRun)
    run.handle({"type": "result", "subtype": "error_max_turns", "is_error": True})
    assert ev.of(Finished) == [Finished(False, "", "error_max_turns")]


def test_claude_is_started_so_it_asks_terminall_and_never_a_hidden_dialog():
    argv = ClaudeRun("/tmp", Recorder()).argv("claude")
    assert argv[argv.index("--permission-prompt-tool") + 1] == "stdio"
    assert argv[argv.index("--disallowedTools") + 1] == "AskUserQuestion"
    assert "--dangerously-skip-permissions" not in argv and "--permission-mode" not in argv


def test_codex_messages_become_the_shared_events():
    run, ev = adapter(CodexRun, root="/code/app")
    run.begin("Do it")
    assert run.sent[-1]["method"] == "initialize"
    run.handle({"id": 1, "result": {}})
    assert run.sent[-2] == {"jsonrpc": "2.0", "method": "initialized"}
    start = run.sent[-1]
    assert start["method"] == "thread/start" and start["params"] == {"cwd": "/code/app", "approvalPolicy": "untrusted",
                                                                    "sandbox": "workspace-write"}
    run.handle({"id": 2, "result": {"thread": {"id": "t-1"}}})
    assert ev.of(Started) == [Started("t-1")]
    assert run.sent[-1]["method"] == "turn/start" and run.sent[-1]["params"] == {
        "threadId": "t-1", "input": [{"type": "text", "text": "Do it"}]}

    run.handle({"method": "item/started", "params": {"item": {"type": "commandExecution", "command": "npm test"}}})
    run.handle({"method": "item/commandExecution/requestApproval", "id": 0,
                "params": {"command": "npm test", "reason": "needs network"}})
    a = ev.of(Approval)[0]
    assert (a.id, a.kind, a.title) == ("0", "command", "run npm test") and "needs network" in a.detail
    assert run.answer("0", True)
    assert run.sent[-1] == {"jsonrpc": "2.0", "id": 0, "result": {"decision": "accept"}}

    run.handle({"method": "item/started", "params": {"item": {"type": "fileChange", "id": "f1",
                                                              "changes": [{"path": "src/a.py"}]}}})
    run.handle({"method": "item/fileChange/requestApproval", "id": 5, "params": {"itemId": "f1"}})
    assert ev.of(Approval)[1].title == "change files: src/a.py"
    assert run.answer("5", False) and run.sent[-1]["result"] == {"decision": "decline"}
    run.handle({"method": "execCommandApproval", "id": 6, "params": {"command": ["git", "push"]}})
    assert run.answer("6", False) and run.sent[-1]["result"] == {"decision": "denied"}     # the older names

    run.handle({"method": "item/tool/requestUserInput", "id": 7, "params": {}})
    assert run.sent[-1]["id"] == 7 and "error" in run.sent[-1]                             # refused, not left waiting
    run.handle({"method": "item/completed", "params": {"item": {"type": "agentMessage", "text": "Halfway."}}})
    run.handle({"method": "turn/completed", "params": {"turn": {"status": "completed", "items": [
        {"type": "agentMessage", "text": "Report: all good."}]}}})
    assert ev.of(Message) == [Message("Halfway.")]
    assert ev.of(Finished) == [Finished(True, "Report: all good.", "")]


def test_an_interrupted_codex_turn_and_a_refused_request_finish_without_an_answer():
    run, ev = adapter(CodexRun)
    run.handle({"method": "turn/completed", "params": {"turn": {"status": "interrupted", "items": []}}})
    assert ev.of(Finished) == [Finished(False, "", "the turn interrupted")]
    run, ev = adapter(CodexRun)
    run.begin("x")
    run.handle({"id": 1, "error": {"message": "not logged in"}})
    assert ev.of(Finished)[0].ok is False and "not logged in" in ev.of(Finished)[0].error


# ---------------------------------------------------------------------------- the process
SCRIPT = """
import json, sys, time
for line in sys.stdin:
    m = json.loads(line)
    if m.get("say") == "hang":
        time.sleep(60)
    print(json.dumps({"echo": m.get("say")}), flush=True)
    if m.get("say") == "bye":
        sys.exit(3)
"""


class EchoRun(ProcessRun):
    binary = "python3"

    def argv(self, binary):
        return [sys.executable, "-c", SCRIPT]

    def begin(self, prompt):
        self.send({"say": prompt})

    def handle(self, m):
        self.on_event(Message(m["echo"]))
        if m["echo"] == "done":
            self.finish(True, "the answer")

    def reply(self, approval_id, allow):
        return False


def test_a_run_reads_its_process_and_ends_it_when_done(tmp_path):
    ev = Recorder()
    run = EchoRun(str(tmp_path), ev)
    run.start("done")
    wait_until(lambda: ev.of(Finished))
    assert ev.of(Message) == [Message("done")] and ev.of(Finished) == [Finished(True, "the answer", "")]
    wait_until(lambda: run.proc.poll() is not None)


def test_a_process_that_ends_early_reports_why(tmp_path):
    ev = Recorder()
    EchoRun(str(tmp_path), ev).start("bye")
    wait_until(lambda: ev.of(Finished))
    assert ev.of(Finished)[0].ok is False and "exit code 3" in ev.of(Finished)[0].error


def test_stop_ends_the_whole_process_group_once(tmp_path):
    ev = Recorder()
    run = EchoRun(str(tmp_path), ev)
    run.start("hang")
    run.stop()
    wait_until(lambda: run.proc.poll() is not None)
    assert ev.of(Finished) == [Finished(False, "", "Stopped.")]
    assert not run.answer("x", True)


def test_a_missing_agent_or_folder_is_said_plainly(tmp_path):
    run = EchoRun(str(tmp_path / "gone"), Recorder())
    with pytest.raises(Exception, match="doesn't exist"):
        run.start("x")
    run = EchoRun(str(tmp_path), Recorder())
    run.binary = "no-such-agent-cli"
    with pytest.raises(Exception, match="isn't installed"):
        run.start("x")


def test_the_runner_offers_only_installed_agents():
    r = Runner(installed=lambda agent: agent == "codex")
    assert r.available() == ("codex",)
    assert isinstance(r.create("claude", "/tmp", Recorder()), ClaudeRun)
    with pytest.raises(Exception):
        r.create("other", "/tmp", Recorder())


# ---------------------------------------------------------------------------- cards that run in the background
class Runs:
    """A runner whose runs are FakeRuns the test drives."""

    def __init__(self, agents=("claude", "codex")):
        self.made: list[FakeRun] = []
        self.runner = Runner({a: self._make(a) for a in agents}, installed=lambda agent: True)

    def _make(self, agent):
        def make(root, sink):
            run = FakeRun(root, sink, agent=agent)
            self.made.append(run)
            return run
        return make


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def no_codex_window(world):
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()


def test_with_no_session_open_the_card_runs_in_the_background_once_approved(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft(REQUEST)
    by = cards_by_project(chat)
    card = by["paperbell"]
    assert card.target.sid == "background:claude" and card.state == AWAITING and "No window" in card.note
    assert by["terminall"].target.sid != "background:claude"        # an open session still comes first
    assert not runs.made                                             # nothing starts before the approval

    ok, _, c = chat.approve(card.id, shown=(card.prompt(), "background:claude"))
    assert ok and chat.send(c) == RUNNING
    run = runs.made[0]
    assert run.prompt == card.prompt() and run.root == world.roots["paperbell"] and card.sent_text == card.prompt()
    assert chat.edit(card.id, {"goal": "x"})["error"] and chat.remove(card.id)["error"]     # on its way

    run.emit(Started("s-9"))
    run.emit(Activity("Read README.md"))
    run.emit(Approval("a1", "command", "run npm test", "$ npm test"))
    assert card.state == ASKING and "run npm test" in card.note
    assert [k for k, _ in chat.take_notices()] == ["approval"]
    view = next(v for v in chat.view()["cards"] if v["id"] == card.id)
    assert view["background"] and view["running"] and view["approvals"][0]["detail"] == "$ npm test"
    assert chat.summary()["asking"] == 1

    assert chat.answer_run(card.id, "a1", True) == {"ok": True} and run.answers == [("a1", True)]
    assert card.state == RUNNING and "error" in chat.answer_run(card.id, "a1", True)
    run.emit(Message("Tests pass."))
    run.emit(Finished(True, "Done: logging added."))
    assert card.state == DELIVERED and card.run_answer == "Done: logging added." and card.run_session == "s-9"
    assert not chat.runs and [k for k, _ in chat.take_notices()] == ["finished"]
    kinds = [x[1] for x in card.run_log]
    assert kinds == ["activity", "asks", "allowed", "message"]


def test_two_runs_never_work_in_one_folder_at_once(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft("In paperbell fix the login bug")
    chat.draft("In paperbell update the readme")
    first, second = sorted((c for c in chat.cards), key=lambda c: c.id)
    chat.send(chat.approve(first.id)[2])
    assert chat.send(chat.approve(second.id)[2]) == "blocked" and "Another background run" in second.note
    assert len(runs.made) == 1
    runs.made[0].emit(Finished(True, "ok"))
    assert chat.send(chat.approve(second.id)[2]) == RUNNING and len(runs.made) == 2


def test_the_user_can_pick_the_other_agent_or_an_open_session_instead(world):
    no_codex_window(world)
    chat = world.chat(runner=Runs().runner)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    assert {t.sid for t in card.choices} >= {"background:claude", "background:codex"}
    assert chat.choose_target(card.id, "background:codex") == {"ok": True}
    assert card.target.agent == "codex" and card.state == AWAITING


def test_a_stopped_or_failed_run_can_be_retried(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    chat.send(chat.approve(card.id)[2])
    assert chat.stop_run(card.id) == {"ok": True} and runs.made[0].stopped
    assert card.state == FAILED and "You stopped" in card.note
    assert not chat.approve(card.id)[0]                     # it ran before: only an explicit retry
    ok, _, c = chat.approve(card.id, retry=True)
    assert ok and chat.send(c) == RUNNING and len(runs.made) == 2
    runs.made[1].emit(Finished(False, "", "the turn failed"))
    assert card.state == FAILED and "the turn failed" in card.note


def test_a_chain_takes_a_background_steps_answer_from_the_run(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft("Ask codex to review paperbell, then ask claude to fix what it found in paperbell")
    steps = sorted((c for c in chat.cards if c.chain), key=lambda c: c.step)
    assert len(steps) == 2
    first, second = steps
    assert first.target.sid == "background:codex" and second.target.sid == "background:claude"
    assert second.state == WAITING
    ok, _, send = chat.approve_chain(first.chain, "auto", chat.revision(first.chain))
    assert ok and [c.id for c in send] == [first.id]
    chat.send(first)
    runs.made[0].emit(Finished(True, "Found two bugs: A and B."))
    ready = chat.advance()
    assert [(c.id, auto) for c, auto in ready] == [(second.id, True)]
    assert second.input == "Found two bugs: A and B." and "in the background" in second.input_from
    assert chat.send(second) == RUNNING and "Found two bugs" in runs.made[1].prompt
    assert chat.complete() == []                                  # its last step still runs
    runs.made[1].emit(Finished(True, "Fixed A and B."))
    assert [c.id for c in chat.complete()] == [second.id] and second.finished


def test_a_chain_running_in_the_background_pauses_approvals_but_not_its_own_answers(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft("Ask codex to review paperbell, then ask claude to fix what it found in paperbell")
    first, second = sorted((c for c in chat.cards if c.chain), key=lambda c: c.step)
    chat.draft(REQUEST)
    other = cards_by_project(chat)["terminall"]
    chat.approve_chain(first.chain, "auto", chat.revision(first.chain))
    chat.send(first)
    runs.made[0].emit(Approval("a1", "command", "run make", "make"))
    assert first.state == ASKING and chat.paused()["step"] == 1
    assert not chat.approve(other.id)[0] and other.state == AWAITING            # nothing else starts meanwhile
    assert chat.answer_run(first.id, "a1", True) == {"ok": True}                # its question is still answered
    assert chat.paused()["step"] == 1
    runs.made[0].emit(Finished(True, "Found two bugs."))
    assert chat.advance() == [(second, True)] and chat.paused()["step"] == 2   # handed on, no gap
    assert chat.send(second) == RUNNING and chat.stop_run(second.id).get("ok")  # Stop works too
    runs.made[1].emit(Finished(False, "", "stopped"))
    assert second.state == FAILED and chat.paused() is None
    assert chat.approve(other.id)[0]


def test_after_a_restart_a_run_that_was_going_is_never_started_again(world, tmp_path):
    no_codex_window(world)
    runs = Runs()
    inbox = Inbox(str(tmp_path / "inbox.json"))
    chat = world.chat(runner=runs.runner, inbox=inbox)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    chat.send(chat.approve(card.id)[2])
    runs.made[0].emit(Approval("a1", "command", "run make", "make"))
    saved = json.loads(open(tmp_path / "inbox.json").read())
    assert any(c["state"] == ASKING for c in saved["cards"])

    again = world.chat(runner=runs.runner, inbox=Inbox(str(tmp_path / "inbox.json")))
    restored = again.find(card.id)
    assert restored.state == AWAITING and restored.run_approvals == [] and "ran in the background before" in restored.note
    assert any("stopped the run too" in note for _, _, note in restored.log)
    assert len(runs.made) == 1 and not again.runs
    assert not again.approve(card.id)[0] and again.approve(card.id, retry=True)[0]


def test_a_card_or_chain_running_in_the_background_stays_listed(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft("Ask codex to review paperbell, then ask claude to fix what it found in paperbell")
    first = min((c for c in chat.cards if c.chain), key=lambda c: c.step)
    chat.approve_chain(first.chain, "auto", chat.revision(first.chain))
    chat.send(first)
    assert "on its way" in chat.remove_chain(first.chain)["error"] and len(chat.cards) == 2
    runs.made[0].emit(Finished(True, "Found two bugs."))
    assert chat.remove_chain(first.chain)["ok"]


def test_closing_terminall_stops_every_run(world):
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    chat.send(chat.approve(card.id)[2])
    chat.stop_all()
    assert runs.made[0].stopped and card.state == FAILED and not chat.runs


def test_without_an_installed_agent_nothing_changes(world):
    no_codex_window(world)
    chat = world.chat(runner=Runs(agents=()).runner)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    assert card.target is None and "No Claude Code or Codex session is open" in card.note


def test_a_background_target_is_a_stable_part_of_the_approval():
    t = drafts.background_target("claude", "/code/app")
    assert drafts.is_background(t) and not drafts.is_background(None)
    assert t.label.endswith(" · in the background (no window)")
    assert drafts.identity(t) == drafts.identity(drafts.background_target("claude", "/code/app"))
    assert drafts.identity(t) != drafts.identity(drafts.background_target("codex", "/code/app"))


DETACHED = """
import subprocess, sys, time
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
open(sys.argv[1], "w").write(str(child.pid))
time.sleep(60)
"""


class DetachingRun(EchoRun):
    """Starts a child in a session of its own, as Claude does with a background task."""

    def argv(self, binary):
        return [sys.executable, "-c", DETACHED, os.path.join(self.root, "child.pid")]

    def begin(self, prompt):
        pass


def test_stop_also_ends_what_the_agent_started_in_a_session_of_its_own(tmp_path):
    run = DetachingRun(str(tmp_path), Recorder())
    run.start("x")
    pid_file = tmp_path / "child.pid"
    wait_until(lambda: pid_file.exists() and pid_file.read_text().strip())
    child = int(pid_file.read_text())
    assert alive(child)
    run.stop()                                             # returns once it has ended too
    assert not alive(child)


DETACH_THEN_EXIT = """
import os, subprocess, sys, time
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
open(sys.argv[1], "w").write(str(child.pid))
while not os.path.exists(sys.argv[1] + ".go"):
    time.sleep(0.05)
"""


class DetachThenExitRun(DetachingRun):
    """Starts a child in a session of its own, then exits (when told to) and leaves it running."""

    def argv(self, binary):
        return [sys.executable, "-c", DETACH_THEN_EXIT, os.path.join(self.root, "child.pid")]


def end(pid):
    try:
        os.kill(pid, 9)
    except OSError:
        pass


def test_what_the_agent_started_is_ended_even_when_the_agent_exited_first(tmp_path):
    ev = Recorder()
    run = DetachThenExitRun(str(tmp_path), ev)
    run.start("x")
    pid_file = tmp_path / "child.pid"
    wait_until(lambda: pid_file.exists() and pid_file.read_text().strip())
    child = int(pid_file.read_text())
    try:
        wait_until(lambda: child in run._tree)                 # tracked while the agent runs
        (tmp_path / "child.pid.go").write_text("")             # the agent exits; its child is no longer below it
        wait_until(lambda: ev.of(Finished), 10)
        assert not alive(child) and ev.of(Finished)[0].leftover == () and not ev.of(Finished)[0].unverified
    finally:
        end(child)


def test_processes_that_cant_be_listed_are_not_taken_for_none(monkeypatch):
    import terminall.agent.runs.base as base

    class Done:
        def __init__(self, code, out):
            self.returncode, self.stdout = code, out
    monkeypatch.setattr(base.subprocess, "run", lambda *a, **k: Done(1, ""))
    assert base.descendants(os.getpid()) is None
    monkeypatch.setattr(base.subprocess, "run", lambda *a, **k: Done(0, "  "))
    assert base.descendants(os.getpid()) is None

    def broken(*a, **k):
        raise OSError("no ps")
    monkeypatch.setattr(base.subprocess, "run", broken)
    assert base.descendants(os.getpid()) is None
    monkeypatch.setattr(base.subprocess, "run", lambda *a, **k: Done(0, "100 1\n200 100\n300 200\n400 1\n"))
    assert sorted(base.descendants(100)) == [200, 300] and base.descendants(400) == []


def test_a_run_whose_processes_cant_be_listed_says_its_cleanup_is_unverified(tmp_path, monkeypatch):
    import terminall.agent.runs.base as base
    monkeypatch.setattr(base, "descendants", lambda pid: None)
    ev = Recorder()
    run = DetachingRun(str(tmp_path), ev)
    run.start("x")
    pid_file = tmp_path / "child.pid"
    wait_until(lambda: pid_file.exists() and pid_file.read_text().strip())
    child = int(pid_file.read_text())
    try:
        run.stop()
        assert ev.of(Finished)[0].unverified and run.unverified() and run.proc.poll() is not None
    finally:
        end(child)


def test_a_session_without_a_terminal_is_never_a_place_to_type(world, monkeypatch):
    import terminall.store as store_module
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("??", "claude")})   # claude -p, say
    world.store.refresh()
    s = world.store.find_session("11111111-1111-4111-8111-111111111111")
    assert s.live and s.tty == "-" and not drafts.eligible(s)


# ---------------------------------------------------------------------------- one run per folder, until its processes end
def two_background_cards(world, runs, same_folder=True):
    """Two cards that run in the background: both in paperbell, or one in paperbell and one in terminall."""
    no_codex_window(world)
    chat = world.chat(runner=runs.runner)
    if same_folder:
        chat.draft("In paperbell fix the login bug")
        chat.draft("In paperbell update the readme")
        first, second = sorted(chat.cards, key=lambda c: c.id)
    else:
        chat.draft(REQUEST)
        by = cards_by_project(chat)
        first, second = by["paperbell"], by["terminall"]
        assert chat.choose_target(second.id, "background:claude") == {"ok": True}
    return chat, first, second


class SlowRuns(Runs):
    """Runs whose creation waits for `go`: two approvals then meet where a run is set up."""

    def __init__(self):
        super().__init__()
        self.go = threading.Event()
        self.creating = threading.Event()
        self.runner.create = self._slow(self.runner.create)

    def _slow(self, create):
        def slow(agent, root, sink):
            self.creating.set()
            self.go.wait(2)
            return create(agent, root, sink)
        return slow


def at_once(*calls):
    """Runs the calls in threads that start together; returns their results in order."""
    barrier, out = threading.Barrier(len(calls)), [None] * len(calls)

    def go(i, call):
        barrier.wait()
        out[i] = call()
    threads = [threading.Thread(target=go, args=(i, c)) for i, c in enumerate(calls)]
    for t in threads:
        t.start()
    return threads, out


def test_two_approvals_at_the_same_moment_start_one_run_in_a_folder(world):
    runs = SlowRuns()
    chat, first, second = two_background_cards(world, runs)
    a, b = chat.approve(first.id)[2], chat.approve(second.id)[2]
    threads, states = at_once(lambda: chat.send(a), lambda: chat.send(b))
    runs.creating.wait(2)
    runs.go.set()
    for t in threads:
        t.join(5)
    assert sorted(states) == ["blocked", RUNNING] and len(runs.made) == 1
    blocked = first if first.state == "blocked" else second
    assert "Another background run is working in" in blocked.note


def test_runs_in_two_folders_still_work_side_by_side(world):
    runs = SlowRuns()
    chat, first, second = two_background_cards(world, runs, same_folder=False)
    a, b = chat.approve(first.id)[2], chat.approve(second.id)[2]
    threads, states = at_once(lambda: chat.send(a), lambda: chat.send(b))
    runs.go.set()
    for t in threads:
        t.join(5)
    assert states == [RUNNING, RUNNING] and len(runs.made) == 2 and len(chat.held) == 2


def test_a_stopping_run_keeps_its_folder_until_its_processes_have_ended(world):
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)
    chat.send(chat.approve(first.id)[2])
    run = runs.made[0]
    run.cleanup = threading.Event()                       # its processes take a while to end
    stopping = threading.Thread(target=chat.stop_run, args=(first.id,))
    stopping.start()
    wait_until(lambda: run.stopped)
    view = next(v for v in chat.view()["cards"] if v["id"] == first.id)
    assert first.state == RUNNING and "Stopping" in first.note and view["stopping"]
    assert "You stopped" not in first.note
    assert chat.send(chat.approve(second.id)[2]) == "blocked" and len(runs.made) == 1

    run.cleanup.set()
    stopping.join(5)
    assert first.state == FAILED and "You stopped" in first.note and not chat.held
    assert chat.send(chat.approve(second.id)[2]) == RUNNING and len(runs.made) == 2


def test_processes_that_outlive_being_stopped_keep_the_folder_reserved(world):
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)
    chat.send(chat.approve(first.id)[2])
    run = runs.made[0]
    run.left = [4321]
    chat.stop_run(first.id)
    view = next(v for v in chat.view()["cards"] if v["id"] == first.id)
    assert first.state == FAILED and first.note.startswith("Cleanup incomplete") and "4321" in first.note
    assert view["cleanupIncomplete"] and not view["running"]
    assert chat.send(chat.approve(second.id)[2]) == "blocked" and "still running" in second.note

    run.left = []                                          # they ended
    assert not next(v for v in chat.view()["cards"] if v["id"] == first.id)["cleanupIncomplete"]
    assert "ended since" in first.note
    assert chat.send(chat.approve(second.id)[2]) == RUNNING


def test_a_run_whose_cleanup_couldnt_be_checked_keeps_its_folder_reserved(world):
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)
    chat.send(chat.approve(first.id)[2])
    run = runs.made[0]
    run.unsure = True                                      # what it started couldn't be listed
    chat.stop_run(first.id)
    view = next(v for v in chat.view()["cards"] if v["id"] == first.id)
    assert first.state == FAILED and first.note.startswith("Cleanup unverified")
    assert view["cleanupIncomplete"] and view["cleanupUnverified"]
    assert chat.send(chat.approve(second.id)[2]) == "blocked" and "couldn't check" in second.note
    assert chat.send(chat.approve(second.id)[2]) == "blocked"          # nothing known left, still unknown
    assert len(runs.made) == 1


def test_a_run_that_cant_start_frees_its_folder_at_once(world):
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)

    def refuse(prompt):
        raise RunError("claude isn't installed")
    make = runs.runner.adapters["claude"]
    runs.runner.adapters["claude"] = lambda root, sink: setattr(r := make(root, sink), "start", refuse) or r
    assert chat.send(chat.approve(first.id)[2]) == FAILED and "isn't installed" in first.note
    assert not chat.held and not chat.runs
    runs.runner.adapters["claude"] = make
    assert chat.send(chat.approve(second.id)[2]) == RUNNING


def test_stopping_a_run_while_it_is_set_up_means_it_never_starts(world):
    runs = SlowRuns()
    chat, first, second = two_background_cards(world, runs)
    card = chat.approve(first.id)[2]
    sending = threading.Thread(target=chat.send, args=(card,))
    sending.start()
    runs.creating.wait(2)
    assert chat.stop_run(first.id) == {"ok": True}
    runs.go.set()
    sending.join(5)
    assert runs.made[0].prompt is None                    # created, never started
    assert first.state == FAILED and "before it started" in first.note and not chat.held and not chat.runs


def test_closing_terminall_stops_a_run_that_is_still_being_set_up(world):
    runs = SlowRuns()
    chat, first, _ = two_background_cards(world, runs)
    sending = threading.Thread(target=chat.send, args=(chat.approve(first.id)[2],))
    sending.start()
    runs.creating.wait(2)
    chat.stop_all()
    runs.go.set()
    sending.join(5)
    assert runs.made[0].prompt is None and first.state == FAILED and not chat.held


def test_a_late_event_of_an_earlier_run_changes_nothing_on_the_retry(world):
    runs = Runs()
    chat, first, _ = two_background_cards(world, runs)
    chat.send(chat.approve(first.id)[2])
    chat.stop_run(first.id)
    chat.send(chat.approve(first.id, retry=True)[2])
    old, new = runs.made
    old.on_event(Finished(False, "", "late"))
    old.on_event(Message("from the old run"))
    assert first.state == RUNNING and chat.runs[first.id] is new and chat.held
    assert not any("from the old run" in x[2] for x in first.run_log)


# ---------------------------------------------------------------------------- the process ends before the run does
class Watched(Recorder):
    """Records, with each Finished, whether the run's process had ended by then."""

    def __init__(self):
        super().__init__()
        self.run = None
        self.ended_first = []

    def __call__(self, event):
        if isinstance(event, Finished):
            self.ended_first.append(self.run.proc is None or self.run.proc.poll() is not None)
        super().__call__(event)


def watched(cls, tmp_path):
    ev = Watched()
    run = ev.run = cls(str(tmp_path), ev)
    return run, ev


def test_finished_is_told_only_once_the_process_has_ended(tmp_path):
    for say in ("done", "hang"):
        run, ev = watched(EchoRun, tmp_path)
        run.start(say)
        if say == "hang":
            run.stop()                                     # returns once it has ended
            assert run.proc.poll() is not None
        wait_until(lambda: ev.of(Finished))
        assert ev.ended_first == [True] and ev.of(Finished)[0].leftover == ()


STUBBORN = """
import json, signal, time
signal.signal(signal.SIGTERM, signal.SIG_IGN)
print(json.dumps({"echo": "ready"}), flush=True)
time.sleep(60)
"""


class StubbornRun(EchoRun):
    def argv(self, binary):
        return [sys.executable, "-c", STUBBORN]

    def begin(self, prompt):
        pass


def test_a_process_that_ignores_being_asked_to_end_is_forced_before_the_run_ends(tmp_path, monkeypatch):
    import terminall.agent.runs.base as base
    monkeypatch.setattr(base, "STOP_GRACE", 0.5)
    run, ev = watched(StubbornRun, tmp_path)
    run.start("x")
    wait_until(lambda: ev.of(Message))                     # it ignores SIGTERM from here
    began = time.monotonic()
    run.stop()
    assert time.monotonic() - began >= 0.5                 # asked, waited, then forced
    assert run.proc.poll() is not None and ev.ended_first == [True] and run.leftover() == []


def test_the_process_ending_and_stop_at_once_still_end_the_run_once(tmp_path):
    for _ in range(5):
        ev = Recorder()
        run = EchoRun(str(tmp_path), ev)
        run.start("bye")                                   # it exits by itself right away
        threads, _ = at_once(run.stop, run.stop)
        for t in threads:
            t.join(10)
        wait_until(lambda: ev.of(Finished))
        assert len(ev.of(Finished)) == 1


class FailingBegin(EchoRun):
    def argv(self, binary):
        return [sys.executable, "-c", "import time; time.sleep(60)"]

    def begin(self, prompt):
        raise BrokenPipeError(32, "Broken pipe")


def test_a_process_that_fails_right_after_starting_is_ended_before_the_run_is(tmp_path):
    run, ev = watched(FailingBegin, tmp_path)
    run.start("x")                                         # no RunError: it ends like any run
    assert ev.ended_first == [True] and "stopped right after starting" in ev.of(Finished)[0].error


def test_a_run_stopped_before_it_starts_starts_nothing(tmp_path):
    ev = Recorder()
    run = EchoRun(str(tmp_path), ev)
    run.stop()
    run.start("hang")
    assert run.proc is None and ev.of(Finished) == [Finished(False, "", "Stopped.")]


def test_with_real_processes_a_folder_takes_a_new_run_only_after_the_stopped_one_has_exited(world, monkeypatch):
    import terminall.agent.runs.base as base
    monkeypatch.setattr(base, "STOP_GRACE", 0.5)
    made = []

    def stubborn(root, sink):
        made.append(StubbornRun(root, sink))
        return made[-1]
    no_codex_window(world)
    chat = world.chat(runner=Runner({"claude": stubborn}, installed=lambda agent: True))
    chat.draft("In paperbell fix the login bug")
    chat.draft("In paperbell update the readme")
    first, second = sorted(chat.cards, key=lambda c: c.id)
    assert chat.send(chat.approve(first.id)[2]) == RUNNING
    wait_until(lambda: any(x[1] == "message" for x in first.run_log))     # it ignores SIGTERM now
    stopping = threading.Thread(target=chat.stop_run, args=(first.id,))
    stopping.start()
    wait_until(lambda: made[0]._stopping)
    assert chat.send(chat.approve(second.id)[2]) == "blocked"           # still ending
    stopping.join(10)
    assert made[0].proc.poll() is not None and first.state == FAILED
    assert chat.send(chat.approve(second.id)[2]) == RUNNING
    chat.stop_all()
    assert all(r.proc.poll() is not None for r in made) and not chat.held


def test_a_run_that_fails_right_after_its_process_started_frees_the_folder_once_it_has_ended(world):
    no_codex_window(world)
    made = []

    def failing(root, sink):
        made.append(FailingBegin(root, sink))
        return made[-1]
    chat = world.chat(runner=Runner({"claude": failing}, installed=lambda agent: True))
    chat.draft("In paperbell fix the login bug")
    card = chat.cards[0]
    assert chat.send(chat.approve(card.id)[2]) == FAILED
    assert "stopped right after starting" in card.note and made[0].proc.poll() is not None
    assert not chat.held and not chat.runs


# ---------------------------------------------------------------------------- what each run changed
def g(root, *args):
    subprocess.run(["git", "-C", str(root), "-c", "user.name=T", "-c", "user.email=t@example.com", *args],
                   check=True, capture_output=True)


def changes_of(chat, card):
    return next(v for v in chat.view()["cards"] if v["id"] == card.id)["runChanges"]


def paths(changes):
    return sorted(f["path"] for f in changes["files"])


def test_each_run_shows_what_it_changed_and_a_retry_starts_over(world):
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)
    root = world.roots["paperbell"]
    g(root, "commit", "-q", "--allow-empty", "-m", "init")
    chat.send(chat.approve(first.id)[2])
    assert changes_of(chat, first) is None and first.run_start["git"]["head"]       # recorded before it started
    open(os.path.join(root, "a.py"), "w").write("a\n")
    runs.made[0].emit(Finished(False, "", "the turn failed"))
    c = changes_of(chat, first)
    assert c["state"] == "complete" and paths(c) == ["a.py"] and c["mixed"] == []

    chat.send(chat.approve(second.id)[2])                                           # holds the folder now
    open(os.path.join(root, "b.py"), "w").write("b\n")
    assert chat.send(chat.approve(first.id, retry=True)[2]) == "blocked"
    assert paths(changes_of(chat, first)) == ["a.py"]                               # kept for review
    runs.made[1].emit(Finished(True, "ok"))
    assert second.state == DELIVERED and paths(changes_of(chat, second)) == ["b.py"]

    assert chat.send(chat.approve(first.id, retry=True)[2]) == RUNNING
    assert first.run_changes == {} and set(first.run_start["git"]["dirty"]) == {"a.py", "b.py"}
    open(os.path.join(root, "c.py"), "w").write("c\n")
    chat.stop_run(first.id)
    c = changes_of(chat, first)
    assert first.state == FAILED and paths(c) == ["c.py"] and "already had uncommitted changes" in c["mixed"][0]


def test_the_end_is_looked_at_only_after_the_runs_processes_have_ended(world):
    runs = Runs()
    chat, first, _ = two_background_cards(world, runs)
    root = world.roots["paperbell"]
    chat.send(chat.approve(first.id)[2])
    run = runs.made[0]
    run.cleanup = threading.Event()
    stopping = threading.Thread(target=chat.stop_run, args=(first.id,))
    stopping.start()
    wait_until(lambda: run.stopped)
    open(os.path.join(root, "late.py"), "w").write("written while it was ending\n")
    run.cleanup.set()
    stopping.join(5)
    assert paths(changes_of(chat, first)) == ["late.py"]


def test_git_failing_at_the_end_still_frees_the_folder(world, monkeypatch):
    import terminall.git as git_module
    runs = Runs()
    chat, first, second = two_background_cards(world, runs)
    chat.send(chat.approve(first.id)[2])

    def broken(root):
        raise OSError("git is gone")
    monkeypatch.setattr(git_module, "snapshot", broken)
    runs.made[0].emit(Finished(True, "done"))
    c = changes_of(chat, first)
    assert first.state == DELIVERED and c["state"] == "unavailable" and "OSError" in c["reason"]
    assert not chat.held and chat.send(chat.approve(second.id)[2]) == RUNNING


def test_a_folder_outside_git_runs_but_shows_no_changes(world):
    import shutil
    runs = Runs()
    chat, first, _ = two_background_cards(world, runs)
    shutil.rmtree(os.path.join(world.roots["paperbell"], ".git"))
    assert chat.send(chat.approve(first.id)[2]) == RUNNING
    runs.made[0].emit(Finished(True, "done"))
    c = changes_of(chat, first)
    assert first.state == DELIVERED and c["state"] == "unavailable" and "isn't a git worktree" in c["reason"]


def test_other_sessions_in_the_repository_are_said(world, monkeypatch):
    from terminall.claude.session import Session
    runs = Runs()
    chat, first, second = two_background_cards(world, runs, same_folder=False)       # second: terminall
    chat.send(chat.approve(second.id)[2])
    monkeypatch.setattr(Session, "last_ts", property(lambda s: time.time() + 60))   # its session works meanwhile
    runs.made[0].emit(Finished(True, "done"))
    c = changes_of(chat, second)
    assert c["state"] == "complete" and any("terminall-7" in m for m in c["mixed"])


def test_a_run_going_when_terminall_stopped_has_incomplete_changes_and_old_cards_still_load(world, tmp_path):
    runs = Runs()
    no_codex_window(world)
    inbox_path = tmp_path / "inbox.json"
    chat = world.chat(runner=runs.runner, inbox=Inbox(str(inbox_path)))
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    chat.send(chat.approve(card.id)[2])
    runs.made[0].emit(Activity("Read README.md"))                 # saved while it runs
    again = world.chat(runner=runs.runner, inbox=Inbox(str(inbox_path)))
    restored = again.find(card.id)
    assert restored.run_changes["state"] == "incomplete" and "unknown" in restored.run_changes["reason"]

    saved = json.loads(inbox_path.read_text())
    for c in saved["cards"]:
        c.pop("run_start", None)
        c.pop("run_changes", None)
    inbox_path.write_text(json.dumps(saved))
    old = world.chat(runner=runs.runner, inbox=Inbox(str(inbox_path)))
    assert old.find(card.id).run_changes == {} and changes_of(old, old.find(card.id)) is None


WRITER = """
import json, time
open("half_done.py", "w").write("work in progress\\n")
print(json.dumps({"echo": "wrote"}), flush=True)
time.sleep(60)
"""


class WriterRun(EchoRun):
    """Changes a file in its folder, then works on (until stopped)."""

    def argv(self, binary):
        return [sys.executable, "-c", WRITER]

    def begin(self, prompt):
        pass


def test_with_a_real_process_a_stopped_runs_partial_work_is_shown_before_a_retry(world):
    no_codex_window(world)
    root = world.roots["paperbell"]
    g(root, "commit", "-q", "--allow-empty", "-m", "init")
    open(os.path.join(root, "notes.txt"), "w").write("mine, from before\n")           # a tree that was dirty
    chat = world.chat(runner=Runner({"claude": WriterRun}, installed=lambda agent: True))
    chat.draft("In paperbell fix the login bug")
    card = chat.cards[0]
    assert chat.send(chat.approve(card.id)[2]) == RUNNING
    wait_until(lambda: any(x[1] == "message" for x in card.run_log))
    chat.stop_run(card.id)
    c = changes_of(chat, card)
    assert card.state == FAILED and paths(c) == ["half_done.py"] and c["mixed"]
    assert next(v for v in chat.view()["cards"] if v["id"] == card.id)["retry"]


# ---------------------------------------------------------------------------- an agent in auto mode
def test_auto_mode_approves_an_agents_steps_and_allows_what_its_run_asks_and_off_asks_again(world):
    from terminall.agent import missions
    from terminall.agent.supervisor import AUTO_ALLOWED, Agents, ScriptedSupervisor
    from test_agents import FORM
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    agents = Agents(chat, ScriptedSupervisor)
    created = agents.create(dict(FORM, projects=[world.roots["paperbell"]], mode="ask"))
    m = agents.find(created["id"])

    def refresh():
        think, send = agents.tick()
        for mid, token in think:
            agents.think(mid, token)
        return send

    refresh()
    assert refresh() == [] and m.state == missions.APPROVAL            # asking first: the step waits for you
    assert agents.set_mode(m.id, missions.ON_ITS_OWN) == {"ok": True}
    sent = refresh()                                                   # turned on: it goes without asking
    assert [c.id for c in sent] == [m.card] and chat.send(sent[0]) == RUNNING
    run = runs.made[0]
    run.emit(Approval("a1", "command", "run npm test", "$ npm test"))
    assert chat.find(m.card).state == ASKING
    refresh()                                                          # allowed as you would, and logged
    assert run.answers == [("a1", True)] and chat.find(m.card).state == RUNNING
    assert any(x["body"].get("text", "").startswith(AUTO_ALLOWED + " run npm test") for x in m.messages)

    assert agents.set_mode(m.id, missions.ASK_EACH) == {"ok": True}    # off: the next request waits for you
    run.emit(Approval("a2", "command", "run make", "make"))
    refresh()
    assert run.answers == [("a1", True)] and chat.find(m.card).state == ASKING
    assert agents.set_mode(m.id, "sometimes")["error"] and agents.set_mode("nope", missions.ON_ITS_OWN)["error"]
    texts = [x["body"].get("text", "") for x in m.messages]
    assert any(t.startswith("Auto mode on") for t in texts) and any(t.startswith("Auto mode off") for t in texts)


def test_auto_mode_leaves_a_risky_request_for_you_says_why_once_and_allows_the_rest(world):
    from terminall.agent.supervisor import AUTO_ALLOWED, AUTO_HELD, Agents, ScriptedSupervisor
    from test_agents import FORM
    no_codex_window(world)
    runs = Runs()
    chat = world.chat(runner=runs.runner)
    agents = Agents(chat, ScriptedSupervisor)
    m = agents.find(agents.create(dict(FORM, projects=[world.roots["paperbell"]], mode="auto"))["id"])

    def refresh():
        think, send = agents.tick()
        for mid, token in think:
            agents.think(mid, token)
        return send

    refresh()
    chat.send(refresh()[0])
    run = runs.made[0]
    run.emit(Approval("a1", "command", "run git push origin main", "git push origin main"))
    run.emit(Approval("a2", "command", "run npm test", "npm test"))
    refresh()
    refresh()                                                          # a second refresh says nothing new
    assert run.answers == [("a2", True)]                               # the test run is allowed, the push is not
    card = chat.find(m.card)
    assert card.state == ASKING and [a["id"] for a in card.run_approvals] == ["a1"]
    texts = [x["body"].get("text", "") for x in m.messages]
    assert [t for t in texts if t.startswith(AUTO_HELD)] == [
        f"{AUTO_HELD} run git push origin main — it pushes to a remote. Allow or deny it yourself."]
    assert any(t.startswith(AUTO_ALLOWED + " run npm test") for t in texts)
    view = next(v for v in agents.view() if v["id"] == m.id)
    assert view["held"] == [{"id": "a1", "why": "it pushes to a remote"}]

    assert chat.answer_run(card.id, "a1", False) == {"ok": True}        # you decide; then it goes on
    assert run.answers == [("a2", True), ("a1", False)]
    assert next(v for v in agents.view() if v["id"] == m.id)["held"] == []
