"""Codex rollout parsing, on synthetic files shaped like the ones Codex 0.173 writes (paginated) and
older ones (legacy)."""
import json

from terminall.codex.rollout import CodexTranscript

T0 = "2026-12-02T10:00:{:02d}.000Z"


def line(sec, type_, payload, **extra):
    return json.dumps({"timestamp": T0.format(sec), "type": type_, "payload": payload, **extra},
                      separators=(",", ":"))


def event(sec, payload):
    return line(sec, "event_msg", payload)


def item(sec, it):
    return event(sec, {"type": "item_completed", "thread_id": "t-1", "turn_id": "u-1", "item": it})


def usage(out, total, reasoning=0):
    return {"input_tokens": total - out, "cached_input_tokens": 0, "cache_write_input_tokens": 0,
            "output_tokens": out, "reasoning_output_tokens": reasoning, "total_tokens": total}


PAGINATED = [
    line(0, "session_meta", {"id": "t-1", "cwd": "/tmp/proj", "cli_version": "0.173.0", "history_mode": "paginated",
                             "originator": "codex-tui", "source": "cli"}),
    line(0, "world_state", {"full": True, "state": {}}),
    event(1, {"type": "task_started", "turn_id": "u-1", "model_context_window": 400000}),
    line(1, "turn_context", {"turn_id": "u-1", "cwd": "/tmp/proj", "model": "gpt-test", "approval_policy": "on-request"}),
    item(1, {"type": "UserMessage", "id": "m1", "content": [{"type": "text", "text": "Fix the login bug"}]}),
    item(2, {"type": "AgentMessage", "id": "m2", "content": [{"type": "Text", "text": "Looking at it."}],
             "phase": "commentary"}),
    line(3, "response_item", {"type": "custom_tool_call", "call_id": "c1", "name": "exec", "status": "completed",
                              "input": 'text(await tools.exec_command({cmd:"pytest -q tests/test_login.py"}));'}),
    line(9, "response_item", {"type": "custom_tool_call_output", "call_id": "c1", "output": []}),
    item(9, {"type": "CommandExecution", "id": "x1", "command": ["/bin/zsh", "-lc", "pytest -q tests/test_login.py"],
             "cwd": "file:///tmp/proj", "parsed_cmd": [{"type": "unknown", "cmd": "pytest -q tests/test_login.py"}],
             "status": "failed", "exit_code": 1, "duration": {"secs": 6, "nanos": 0}}),
    item(10, {"type": "CommandExecution", "id": "x2", "command": ["/bin/zsh", "-lc", "sed -n 1,40p app/login.py"],
              "cwd": "file:///tmp/proj", "parsed_cmd": [{"type": "read", "cmd": "sed -n 1,40p app/login.py",
                                                         "name": "login.py", "path": "app/login.py"}],
              "status": "completed", "exit_code": 0, "duration": {"secs": 0, "nanos": 5000}}),
    item(12, {"type": "FileChange", "id": "f1", "status": "completed",
              "changes": {"/tmp/proj/app/login.py": {"type": "update", "unified_diff": "@@ -1 +1 @@\n-a\n+b\n"},
                          "/tmp/proj/tests/test_new.py": {"type": "add", "unified_diff": "+x\n"}}}),
    item(13, {"type": "Extension", "id": "w1", "kind": "web_search", "query": "flask login session", "results": []}),
    line(14, "token_usage_record", {"response_id": "r1", "usage": usage(120, 30000)}),
    event(14, {"type": "token_count", "info": {"total_token_usage": usage(120, 30000),
                                                "last_token_usage": usage(120, 30000, reasoning=20),
                                                "model_context_window": 400000},
               "rate_limits": {"primary": {"used_percent": 12.0, "window_minutes": 300, "resets_at": 1796224079},
                               "secondary": {"used_percent": 3.5, "window_minutes": 10080, "resets_at": 1796810879},
                               "plan_type": "plus"}}),
    item(15, {"type": "AgentMessage", "id": "m3", "content": [{"type": "Text", "text": "Fixed."}],
              "phase": "final_answer"}),
    line(15, "token_usage_record", {"response_id": "r2", "usage": usage(30, 31000)}),
    event(15, {"type": "task_complete", "turn_id": "u-1", "last_agent_message": "Fixed."}),
]


def parse(tmp_path, lines, name="rollout.jsonl"):
    path = tmp_path / name
    path.write_text("\n".join(lines) + "\n")
    t = CodexTranscript(str(path))
    t.update()
    return t, path


def test_paginated_rollout(tmp_path):
    t, _ = parse(tmp_path, PAGINATED)
    assert (t.thread_id, t.history_mode, t.cli_version, t.model, t.cwd) == ("t-1", "paginated", "0.173.0", "gpt-test",
                                                                          "/tmp/proj")
    assert [(e.tool, e.text) for e in t.events] == [
        ("prompt", "Fix the login bug"), ("Bash", "pytest -q tests/test_login.py"), ("Read", "/tmp/proj/app/login.py"),
        ("Edit", "/tmp/proj/app/login.py"), ("Write", "/tmp/proj/tests/test_new.py"), ("WebSearch", "flask login session")]
    bash = t.events[1]
    assert bash.error and bash.done - bash.ts == 6          # started when the command did, not when it was logged
    assert t.edits == [(t.events[3].ts, "/tmp/proj/app/login.py", "Edit"), (t.events[4].ts, "/tmp/proj/tests/test_new.py", "Write")]
    assert [(role, text) for _, role, text in t.turns] == [("user", "Fix the login bug"), ("assistant", "Looking at it.\n\nFixed.")]
    assert t.last_prompt == "Fix the login bug"
    assert not t.busy and not t.pending and t.bad == 0


def test_usage_context_and_limits(tmp_path):
    t, _ = parse(tmp_path, PAGINATED)
    assert sorted(t.msgs) == ["r1", "r2"]                      # usage records win over token_count
    assert sum(m[2] for m in t.msgs.values()) == 150 and all(m[1] == 0 for m in t.msgs.values())
    assert (t.context, t.window) == (29980, 400000)
    assert t.limits["primary"].used_percent == 12.0 and t.limits["secondary"].window_minutes == 10080
    assert t.limits["plan"] == "plus"


def test_a_running_turn_and_a_pending_call(tmp_path):
    # the turn has started and a command waits (for approval or to finish): nothing after the call yet
    t, path = parse(tmp_path, PAGINATED[:7])
    assert t.busy and [e.text for e in t.pending.values()] == ["pytest -q tests/test_login.py"]
    assert [e.tool for e in t.events] == ["prompt"]          # shown as running, not yet as an event
    with open(path, "a") as fh:
        fh.write("\n".join(PAGINATED[7:]) + "\n")
    t.update()
    assert not t.busy and not t.pending


def test_token_count_is_used_without_usage_records(tmp_path):
    lines = [x for x in PAGINATED if '"token_usage_record"' not in x]
    t, _ = parse(tmp_path, lines)
    assert [m[2] for m in t.msgs.values()] == [120]


def test_legacy_rollout(tmp_path):
    lines = [
        line(0, "session_meta", {"id": "t-2", "cwd": "/tmp/old", "cli_version": "0.40.0"}),
        line(1, "turn_context", {"cwd": "/tmp/old", "model": "gpt-old", "approval_policy": "on-request"}),
        event(1, {"type": "user_message", "message": "List the files"}),
        line(2, "response_item", {"type": "function_call", "name": "shell", "call_id": "c9",
                                  "arguments": json.dumps({"command": ["bash", "-lc", "ls -la"]})}),
        line(3, "response_item", {"type": "function_call_output", "call_id": "c9", "output": "a\nb"}),
        event(4, {"type": "patch_apply_end", "success": True, "changes": {"/tmp/old/x.py": {"add": {"content": "x"}}}}),
        event(5, {"type": "agent_message", "message": "Done."}),
        event(5, {"type": "token_count", "info": {"last_token_usage": usage(10, 500)}}),
    ]
    t, _ = parse(tmp_path, lines)
    assert t.history_mode == "legacy"
    assert [(e.tool, e.text, bool(e.done)) for e in t.events] == [
        ("prompt", "List the files", False), ("Bash", "ls -la", True), ("Write", "/tmp/old/x.py", True)]
    assert [role for _, role, _ in t.turns] == ["user", "assistant"]
    assert [m[2] for m in t.msgs.values()] == [10]


def test_broken_lines_are_counted_not_fatal(tmp_path):
    t, _ = parse(tmp_path, PAGINATED[:3] + ["{not json", '{"type":"event_msg"}'] + PAGINATED[3:])
    assert t.bad == 2 and t.thread_id == "t-1" and len(t.events) == 6
