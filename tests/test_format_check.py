import json
import time

from terminall.claude.format_check import FormatWatch, format_issues, warning_text
from terminall.claude.session import RAW_IDLE, Session
from terminall.claude.transcript import Transcript

from conftest import assistant, iso, line, user


def transcript(tmp_path, lines):
    p = tmp_path / "t.jsonl"
    p.write_text("\n".join(lines) + "\n")
    t = Transcript(str(p))
    t.update()
    return t


def session(t, live=True):
    return Session(sid="s1", name="demo", cwd="/tmp", live=live, status=RAW_IDLE, pid=1, tty="ttys001",
                   started=0, status_since=0, main=t, agents=[])


def healthy(now, n):
    out = []
    for i in range(n):
        out += [user(now - 100 + i, f"question {i}"), assistant(now - 99 + i, f"m{i}", [{"type": "text", "text": "ok"}])]
    return out


def test_a_normal_transcript_raises_nothing(tmp_path):
    t = transcript(tmp_path, healthy(time.time(), 30))
    assert (t.records, t.bad) == (60, 0)
    assert format_issues([{"status": "idle"}], 0, [session(t)]) == []


def test_renamed_message_type_is_noticed(tmp_path):
    now = time.time()
    renamed = [line(type="message", role="assistant", timestamp=iso(now - i), message={"content": []}) for i in range(60)]
    issues = format_issues([{"status": "idle"}], 0, [session(transcript(tmp_path, renamed))])
    assert issues == [("silent", "no messages found in the transcript of demo")]


def test_messages_missing_fields_are_noticed(tmp_path):
    now = time.time()
    odd = [line(type="assistant", timestamp=iso(now - i), message={"id": f"x{i}", "content": "text"}) for i in range(8)]
    t = transcript(tmp_path, healthy(now, 10) + odd + ['{"type":"user", broken'])
    assert (t.records, t.bad) == (20, 9)
    assert format_issues([], 0, [session(t)]) == [("messages", "9 of 29 messages in open sessions couldn't be read")]
    assert format_issues([], 0, [session(t, live=False)]) == []      # closed sessions may be from old versions


def test_session_files_are_checked(tmp_path):
    issues = format_issues([{"status": "thinking"}, {"status": "busy"}], 2, [])
    assert [text for _, text in issues] == ["2 session files without a session id or pid", "unknown session status thinking"]
    text = warning_text([text for _, text in issues], "9.0.0")
    assert text.startswith("Claude Code 9.0.0 may have changed its file format") and "issues" in text


def test_store_waits_for_an_issue_to_last_before_warning(store, tmp_path):
    (tmp_path / "sessions" / "1.json").write_text(json.dumps({"status": "busy", "version": "9.0.0"}))
    store.refresh_sessions()
    assert store.format_issues_now == ["1 session file without a session id or pid"]
    assert store.format_issues == []                    # not yet: it may be a file caught mid-write
    store._format_watch.grace = 0
    store.refresh_sessions()
    assert store.format_issues == ["1 session file without a session id or pid"]


def test_a_short_lived_issue_never_warns():
    watch, now = FormatWatch(grace=60), 1000.0
    issue = [("status", "unknown session status starting")]
    assert watch.update(issue, now) == []
    assert watch.update([], now + 1) == []                       # gone again: the clock restarts
    assert watch.update(issue, now + 50) == []
    assert watch.update(issue, now + 111) == ["unknown session status starting"]
