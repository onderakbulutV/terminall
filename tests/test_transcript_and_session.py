import time

from terminall.claude.session import IDLE, INPUT, RAW_BUSY, RAW_IDLE, RAW_WAITING, WORKING, Session
from terminall.claude.transcript import Transcript

from conftest import assistant, user


def write(tmp_path, name, lines):
    p = tmp_path / name
    p.write_text("\n".join(lines) + "\n")
    return str(p)


def session(main, agents=(), status=RAW_BUSY):
    return Session(sid="s1", name="demo", cwd="/tmp/proj", live=True, status=status, pid=1, tty="ttys001",
                   started=0, status_since=0, main=main, agents=list(agents))


def test_parses_tools_results_prompts_and_edits(tmp_path):
    now = time.time()
    path = write(tmp_path, "t.jsonl", [
        user(now - 50, "please fix the bug"),
        assistant(now - 40, "m1", [{"type": "tool_use", "id": "a", "name": "Edit",
                                    "input": {"file_path": "/tmp/proj/app.py"}}]),
        user(now - 39, [{"type": "tool_result", "tool_use_id": "a", "is_error": False}]),
        assistant(now - 30, "m2", [{"type": "tool_use", "id": "b", "name": "Bash",
                                    "input": {"command": "pytest", "description": "Run tests"}}]),
        user(now - 29, [{"type": "tool_result", "tool_use_id": "b", "is_error": True}]),
        assistant(now - 20, "m3", [{"type": "text", "text": "Fixed."}], stop="end_turn"),
    ])
    t = Transcript(path)
    t.update()
    tools = [e for e in t.events if e.kind == "tool"]
    assert [e.tool for e in tools] == ["Edit", "Bash"]
    assert tools[0].done and not tools[0].error
    assert tools[1].error and tools[1].text == "Run tests"
    assert [e.text for e in t.events if e.kind == "prompt"] == ["please fix the bug"]
    assert t.edits[0][1:] == ("/tmp/proj/app.py", "Edit")
    assert t.turns[-1][1:] == ["assistant", "Fixed."]
    assert len(t.msgs) == 3 and t.last_stop == "end_turn"


def test_reads_only_appended_lines(tmp_path):
    now = time.time()
    path = write(tmp_path, "t.jsonl", [user(now - 5, "first")])
    t = Transcript(path)
    t.update()
    with open(path, "a") as fh:
        fh.write(user(now - 1, "second") + "\n")
    t.update()
    assert [e.text for e in t.events] == ["first", "second"]


def test_activity_shows_pending_tool_and_waiting_states(tmp_path):
    now = time.time()
    path = write(tmp_path, "t.jsonl", [
        assistant(now - 3, "m1", [{"type": "tool_use", "id": "x", "name": "Bash",
                                   "input": {"description": "Build"}}]),
    ])
    main = Transcript(path)
    main.update()
    assert session(main).activity() == (WORKING, "Bash: Build")
    assert session(main, status=RAW_WAITING).activity()[0] == INPUT


def test_activity_reports_waiting_on_a_running_subagent(tmp_path):
    now = time.time()
    main = Transcript(write(tmp_path, "main.jsonl", [assistant(now - 9, "m0", [{"type": "text", "text": "ok"}])]))
    main.update()
    agent = Transcript(write(tmp_path, "agent.jsonl", [
        assistant(now - 2, "a1", [{"type": "tool_use", "id": "q", "name": "Read", "input": {"file_path": "/x/y.py"}}]),
    ]))
    agent.update(is_agent=True)
    agent.desc = "Translate the UI"
    assert agent.agent_running(now)
    assert session(main, [agent]).activity() == (WORKING, "⤷ waiting for subagent: Translate the UI · Read: /x/y.py")
    assert session(main, [agent], status=RAW_IDLE).activity()[0] == IDLE

    finished = Transcript(write(tmp_path, "done.jsonl", [assistant(now - 1, "a2", [{"type": "text", "text": "done"}],
                                                                   stop="end_turn")]))
    finished.update(is_agent=True)
    assert not finished.agent_running(now)
    assert session(main, [finished]).activity() == (WORKING, "writing reply…")
