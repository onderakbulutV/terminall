import time

import pytest

from terminall.claude.session import Session
from terminall.claude.transcript import Transcript
from terminall.report import day_bounds, render_report

from conftest import assistant, user


def session(tmp_path, name, lines):
    p = tmp_path / f"{name}.jsonl"
    p.write_text("\n".join(lines) + "\n")
    t = Transcript(str(p))
    t.update()
    return Session(sid=name, name=name, cwd="/tmp/proj", live=False, status="", pid=None, tty="-",
                   started=0, status_since=0, main=t, agents=[])


def test_day_bounds():
    start, end = day_bounds("2026-11-18")
    assert time.localtime(start)[:6] == (2026, 11, 18, 0, 0, 0)
    assert time.localtime(end)[:3] == (2026, 11, 19)
    with pytest.raises(ValueError):
        day_bounds("yesterday")


def test_report_lists_the_days_prompts_files_and_commits(tmp_path):
    start, end = day_bounds("today")
    noon = start + 12 * 3600
    work = session(tmp_path, "api", [
        user(start - 3600, "yesterday's question"),                      # outside the day
        user(noon, "add a health check endpoint"),
        assistant(noon + 60, "m1", [{"type": "tool_use", "id": "a", "name": "Write",
                                     "input": {"file_path": "/tmp/proj/health.py"}}]),
    ])
    idle = session(tmp_path, "old", [user(start - 7200, "nothing today")])
    commits = {"/tmp/proj": [dict(hash="abc1234ffff", ts=noon + 120, subject="Add a health check.", claude=True)]}
    text = render_report([work, idle], start, end, commits)
    assert "**1 session**" in text and "1 prompt ·" in text and "1 file edited" in text and "1 commit" in text
    assert "## api" in text and "## old" not in text
    assert "add a health check endpoint" in text and "yesterday's question" not in text
    assert "- `health.py`" in text
    assert "`abc1234` ✦ Add a health check." in text


def test_report_for_a_quiet_day(tmp_path):
    start, end = day_bounds("2026-01-01")
    assert "No Claude Code activity" in render_report([], start, end, {})


# ---------------------------------------------------------------- one project, Claude Code and Codex
def test_a_project_report_covers_both_agents_failures_commits_and_open_cards(tmp_path):
    from test_codex_rollout import PAGINATED, parse
    from terminall.report import dedupe_commits, in_project, render_project_report
    start, end = day_bounds("2026-12-02")
    noon = start + 12 * 3600
    claude = session(tmp_path, "api", [
        user(noon, "add a health check endpoint"),
        assistant(noon + 60, "m1", [{"type": "tool_use", "id": "a", "name": "Write",
                                     "input": {"file_path": "/tmp/proj/health.py"}}]),
        user(noon + 61, [{"type": "tool_result", "tool_use_id": "a", "is_error": True, "content": "Permission denied"}]),
    ])
    codex_t, _ = parse(tmp_path, PAGINATED)                       # 10:00 UTC on 2026-12-02: Fix the login bug
    codex = Session(sid="codex:1", name="login-fix", cwd="/tmp/proj", live=False, status="", pid=None, tty="-",
                    started=0, status_since=0, main=codex_t, agents=[], agent="codex")
    other = Session(sid="x", name="elsewhere", cwd="/tmp/other", live=False, status="", pid=None, tty="-",
                    started=0, status_since=0, main=None, agents=[])
    git_root = lambda d: "/tmp/proj" if d.startswith("/tmp/proj") else None
    mine = [s for s in (claude, codex, other) if in_project(s, "/tmp/proj", git_root)]
    assert [s.name for s in mine] == ["api", "login-fix"]                                  # project isolation
    shared = dict(hash="abc1234ffff", ts=noon + 120, subject="Add a health check.", claude=False)
    commits = dedupe_commits({"/tmp/proj": [shared, dict(shared), dict(hash="def5678aaaa", ts=noon, subject="Fix login.", claude=False)]})
    pending = [{"step": 2, "state": "waiting for the earlier step", "goal": "Implement the review", "target": "Claude · api (ttys001)"}]
    text = render_project_report("proj", "/tmp/proj", mine, start, end, commits["/tmp/proj"], pending)
    assert "- **Claude Code**: 1 session" in text and "≈$" in text
    assert "- **Codex**: 1 session" in text and "counts toward your ChatGPT plan" in text
    assert "## api (Claude Code)" in text and "## login-fix (Codex)" in text and "elsewhere" not in text
    assert "Fix the login bug" in text and "add a health check endpoint" in text
    assert "## Failures (2)" in text and "pytest -q tests/test_login.py" in text and "Write" in text
    assert "## Commits (2)" in text and text.count("`abc1234`") == 1                           # deduplicated
    assert "Task cards still open (now" in text and "step 2 · waiting for the earlier step · Implement the review → Claude" in text


def test_the_daily_report_is_unchanged_by_the_project_option():
    import subprocess, sys
    r = subprocess.run([sys.executable, "-m", "terminall", "--project", "x"], capture_output=True, text=True,
                       env={"PYTHONPATH": "src", "PATH": "/usr/bin:/bin", "HOME": "/tmp"})
    assert r.returncode == 2 and "--project goes with --report" in r.stderr
