import time

from terminall.claude.session import IDLE, INPUT, RAW_BUSY, RAW_IDLE, RAW_SHELL, RAW_WAITING, WORKING, Session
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


def test_context_uses_the_last_main_iteration_and_survives_compaction(tmp_path):
    from conftest import line, iso
    now = time.time()
    usage = {"input_tokens": 4, "cache_read_input_tokens": 105535, "cache_creation_input_tokens": 3505, "output_tokens": 501,
             "iterations": [
                 {"type": "message", "input_tokens": 2, "cache_read_input_tokens": 51744, "cache_creation_input_tokens": 2047},
                 {"type": "advisor_message", "model": "claude-fable-5-2", "input_tokens": 55485},
                 {"type": "message", "input_tokens": 2, "cache_read_input_tokens": 53791, "cache_creation_input_tokens": 1458},
             ]}
    t = Transcript(write(tmp_path, "t.jsonl", [assistant(now - 9, "m1", [{"type": "text", "text": "hi"}], usage=usage)]))
    t.update()
    assert t.context == 2 + 53791 + 1458            # not the summed top-level usage, not the advisor call
    with open(t.path, "a") as fh:
        fh.write(line(type="system", subtype="compact_boundary", timestamp=iso(now - 5),
                      compactMetadata={"trigger": "auto", "preTokens": 821342}) + "\n")
    t.update()
    assert (t.context, t.context_peak) == (0, 821342)
    s = session(t)
    assert s.context() == (0, 0) and s.context_percent() is None   # unknown until the next reply


def test_context_window_estimate(monkeypatch):
    from terminall import config
    from terminall.claude.session import context_window
    assert context_window("claude-opus-5-5", 150_000, False) == 200_000
    assert context_window("claude-opus-5-5", 150_000, True) == 1_000_000      # settings say opus[1m]
    assert context_window("claude-opus-5-5", 821_342, False) == 1_000_000     # already seen above 200K
    monkeypatch.setattr(config, "CONTEXT_WINDOW", 400_000)
    assert context_window("claude-opus-5-5", 821_342, False) == 400_000       # the config file wins


def test_quiet_working_session_is_stuck_but_a_long_tool_is_not(tmp_path):
    now = time.time()
    quiet = Transcript(write(tmp_path, "q.jsonl", [assistant(now - 900, "m1", [{"type": "text", "text": "…"}])]))
    quiet.update()
    s = session(quiet)
    assert s.is_stuck(now) and s.activity()[1].startswith("⚠ no output for 15m")
    assert not session(quiet, status=RAW_IDLE).is_stuck(now)          # idle sessions are never stuck

    long_tool = Transcript(write(tmp_path, "b.jsonl", [assistant(now - 900, "m2", [
        {"type": "tool_use", "id": "x", "name": "Bash", "input": {"description": "Run the test suite"}}])]))
    long_tool.update()
    s = session(long_tool)
    assert not s.is_stuck(now)
    assert s.activity()[1] == "⏳ Bash running for 15m: Run the test suite"


def test_background_shell_status_reads_as_idle(tmp_path):
    from terminall.claude.format_check import format_issues
    main = Transcript(write(tmp_path, "t.jsonl", [assistant(time.time() - 5, "m1", [{"type": "text", "text": "done"}],
                                                           stop="end_turn")]))
    main.update()
    s = session(main, status=RAW_SHELL)
    assert s.activity() == (IDLE, "⤷ a background command is running") and not s.is_busy
    assert format_issues([{"status": RAW_SHELL}], 0, [s]) == []        # a known status, not a format change


def test_a_pasted_prompt_is_unwrapped(tmp_path):
    from terminall.claude.transcript import unwrap_pastes
    sent = "Reply with only OK. " + "filler " * 300
    recorded = ('\n\n<pasted_content id="393b">\n' + sent[:1022] + '\n</pasted_content id="393b">\n\n' + sent[1022:])
    assert unwrap_pastes(recorded) == sent
    path = tmp_path / "t.jsonl"
    path.write_text(user(time.time(), recorded) + "\n")
    t = Transcript(str(path))
    t.update()
    assert t.turns[-1][2] == sent.strip() and t.events[-1].kind == "prompt"
