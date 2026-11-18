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
