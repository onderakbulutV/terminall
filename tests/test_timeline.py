"""Finding and inspecting work: the session timeline, the Needs attention filter and the command
palette's items, on the demo data and on synthetic stores."""
import json
import time

import pytest

from terminall import timeline, viewmodel
from terminall.claude.transcript import Transcript
from terminall.demo import build_demo, remove_demo_files
from terminall.desktop.bridge import Bridge
from terminall.store import Store

from conftest import FakeGateway, assistant, user


@pytest.fixture
def demo():
    store, gateway = build_demo()
    store.refresh()
    yield store, gateway
    remove_demo_files()


def by_name(store, name):
    return next(s for s in store.all_sessions() if s.name == name)


# ---------------------------------------------------------------- timeline
def test_recorded_failures_of_both_providers(demo):
    store, _ = demo
    with store.lock:
        data = timeline.build(store, None, "is:error")
    errors = {(e["provider"], e["session"]): e for e in data["entries"]}
    assert set(errors) == {("Claude", "api-refactor"), ("Codex", "csv-export-for-orders")}
    claude = errors[("Claude", "api-refactor")]
    assert claude["status"] == "failed" and claude["project"] == "acme-api" and claude["tool"] == "Bash"
    assert claude["detail"].startswith("$ pytest -q") and "assert 429 == 200" in claude["output"]
    codex = errors[("Codex", "csv-export-for-orders")]
    assert "KeyError: 'total'" in codex["output"] and codex["output"].endswith("exit code 1")


def test_a_rows_timeline_and_its_metadata(demo):
    store, _ = demo
    codex = by_name(store, "csv-export-for-orders")
    with store.lock:
        data = timeline.build(store, codex.sid)
    assert data["title"] == "Timeline · csv-export-for-orders" and data["scope"] == "row"
    assert data["meta"]["provider"] == "Codex" and data["meta"]["project"] == "acme-api"
    assert data["meta"]["model"] == "gpt-5-codex" and data["meta"]["status"] == "working"
    kinds = [e["kind"] for e in data["entries"]]
    assert {"prompt", "reply", "tool", "error"} <= set(kinds)
    assert all(e["session"] == "csv-export-for-orders" for e in data["entries"])
    running = [e for e in data["entries"] if e["status"] == "running"]
    assert [e["title"] for e in running] == ["Bash: pytest -q"]          # the call Codex hasn't finished
    times = [e["ts"] for e in data["entries"]]
    assert times == sorted(times, reverse=True)


def test_search_words_and_kinds(demo):
    store, _ = demo
    with store.lock:
        found = timeline.build(store, None, "429")
        prompts = timeline.build(store, None, "is:prompt rate")
        nothing = timeline.build(store, None, "no-such-thing-anywhere")
    assert sorted(e["kind"] for e in found["entries"]) == ["error", "reply"]   # the failure and "429 responses"
    assert prompts["entries"] and all(e["kind"] == "prompt" for e in prompts["entries"])
    assert all("rate" in (e["title"] + e["detail"]).lower() for e in prompts["entries"])
    assert nothing["entries"] == [] and nothing["matched"] == 0 and nothing["total"] > 0


def test_the_demo_has_terminal_activity(demo):
    store, _ = demo
    with store.lock:
        data = timeline.build(store, None, "is:terminal")
    assert [e["title"] for e in data["entries"]][:2] == ["finished: git status · 1s", "started: git status"]
    assert {e["provider"] for e in data["entries"]} == {"Terminal"} and data["entries"][0]["session"] == "⌨ shell"


def test_terminal_activity_and_what_terminall_sent(demo):
    store, _ = demo
    now = time.time()
    store.add_flow(now - 30, "term:ttys004", "⌨ dev server", "tdone", "finished: npm test · 12s")
    store.add_flow(now - 20, "term:ttys004", "⌨ dev server", "tcmd", "npm run lint")
    with store.lock:
        data = timeline.build(store, "term:ttys004")
    assert [(e["kind"], e["title"]) for e in data["entries"]][:2] == [
        ("sent", "terminALL ran: “npm run lint”"), ("terminal", "finished: npm test · 12s")]
    assert data["meta"]["provider"] == "Terminal" and data["notes"]          # says terminals have no transcript


def test_entries_outside_the_history_window_are_left_out(demo):
    store, _ = demo
    store.recent_hours = 0.5                                   # 30 minutes
    with store.lock:
        data = timeline.build(store, by_name(store, "mobile-app").sid)
    assert data["entries"] == [] and data["notes"] == ["No recorded activity from mobile-app in the last 0.5 h."]


def test_a_live_codex_row_without_history_says_so(tmp_path, monkeypatch):
    from test_codex_sessions import make_store
    (tmp_path / "codex").mkdir()
    store, _ = make_store(tmp_path, monkeypatch, [(4100, "ttys007", 5, "codex")])
    with store.lock:
        row = timeline.build(store, "codex:4100")
        everything = timeline.build(store, None)
    assert row["entries"] == [] and "couldn't tell which Codex thread" in row["missing"][0]["reason"]
    assert row["meta"]["model"] == "" and everything["missing"][0]["session"] == "proj"


def test_claude_keeps_a_failed_tools_output_and_a_tools_full_input(tmp_path):
    long_cmd = "python -c 'print(1)' && " * 20
    lines = [
        assistant(time.time() - 60, "m1", [{"type": "tool_use", "id": "t1", "name": "Bash",
                                            "input": {"command": long_cmd, "description": "Long one"}}]),
        user(time.time() - 50, [{"type": "tool_result", "tool_use_id": "t1", "is_error": True,
                                 "content": [{"type": "text", "text": "boom\n" * 1000 + "Traceback: the end"}]}]),
    ]
    path = tmp_path / "t.jsonl"
    path.write_text("\n".join(lines) + "\n")
    t = Transcript(str(path))
    t.update()
    e = t.events[0]
    assert e.error and e.detail.startswith("$ " + long_cmd[:40]) and e.detail.endswith("# Long one")
    assert e.output.endswith("Traceback: the end") and e.output.startswith("…") and len(e.output) == 2000


# ---------------------------------------------------------------- needs attention
def test_needs_attention_keeps_waiting_rows_and_pending_sends(demo):
    store, _ = demo
    with store.lock:
        all_rows = viewmodel.state(store, None, False, True, True)
        only = viewmodel.state(store, None, False, True, True, attention=True)
        kept = viewmodel.state(store, None, False, True, True, attention=True, keep={"term:ttys005"})
    docs = by_name(store, "docs-site").sid
    assert len(all_rows["sessions"]["rows"]) == 6 and all_rows["attention"] == 1
    assert [r["key"] for r in only["sessions"]["rows"]] == [docs] and only["selected"] == docs
    assert "needs attention: 1" in only["sessions"]["title"] and not only["sessions"]["empty"]
    store.find_session(docs).status = "busy"                    # answered and working again: nothing is left
    with store.lock:
        none = viewmodel.state(store, None, False, True, True, attention=True)
    assert none["sessions"]["rows"] == [] and none["sessions"]["empty"].startswith("Nothing needs your attention")
    assert [r["key"] for r in kept["sessions"]["rows"]] == [docs, "term:ttys005"]


def test_a_pending_send_survives_the_filter_and_a_new_selection(demo):
    store, gateway = demo
    bridge = Bridge(store, gateway)
    assert bridge.send("term:ttys005", "ls") == {"clear": True}              # staged, waiting for Enter
    s = bridge.state({"selected": "term:ttys005", "attention": True})
    assert "term:ttys005" in [r["key"] for r in s["sessions"]["rows"]]
    docs = by_name(store, "docs-site").sid
    s = bridge.state({"selected": docs, "attention": True})
    assert "text is waiting for shell — select it to submit" in s["fields"]["message"]
    assert bridge._terminal.is_pending_for("term:ttys005")                    # still bound to its row
    items = {i["key"]: i for i in bridge.palette()}
    assert items["term:ttys005"]["pending"] and not items[docs]["pending"]


# ---------------------------------------------------------------- palette
def test_palette_items(demo):
    store, gateway = demo
    items = Bridge(store, gateway).palette()
    kinds = {i["kind"] for i in items}
    assert kinds == {"project", "claude", "codex", "terminal"}
    projects = {i["label"]: i for i in items if i["kind"] == "project"}
    assert set(projects) == {"acme-api", "docs-site", "mobile-app"}
    acme = projects["acme-api"]
    assert acme["sub"].endswith("· 3 rows") and acme["live"]
    codex = next(i for i in items if i["kind"] == "codex")
    assert codex["label"] == "csv-export-for-orders" and "acme-api" in codex["sub"] and "working" in codex["sub"]
    json.dumps(items)                                            # the page receives it as JSON


def test_bridge_timeline_scopes(demo):
    store, gateway = demo
    bridge = Bridge(store, gateway)
    codex = by_name(store, "csv-export-for-orders").sid
    assert bridge.timeline(codex)["scope"] == "row"
    assert bridge.timeline(codex, "", True)["scope"] == "all"
    assert bridge.timeline(["not", "text"], 42, "yes")["scope"] == "all"     # untrusted input is ignored


# ---------------------------------------------------------------- responsiveness
def test_search_stays_fast_with_twenty_long_sessions(tmp_path):
    """About 20 sessions with long transcripts (1,500 tool calls each, the most the dashboard keeps)."""
    sessions = tmp_path / "sessions"
    sessions.mkdir()
    now = time.time()
    for n in range(20):
        sid = f"00000000-0000-4000-8000-{n:012d}"
        lines = [user(now - 3000, f"Session {n}: refactor module {n} and keep the tests green")]
        for i in range(1500):
            ts = now - 3000 + i
            lines.append(assistant(ts, f"m{n}-{i}", [{"type": "tool_use", "id": f"t{n}-{i}", "name": "Bash",
                                                      "input": {"command": f"pytest -q tests/test_{i % 97}.py"}}]))
            lines.append(user(ts + 0.5, [{"type": "tool_result", "tool_use_id": f"t{n}-{i}", "is_error": i % 250 == 0,
                                          "content": "FAILED: assertion error" if i % 250 == 0 else ""}]))
        proj = tmp_path / "projects" / f"-tmp-p{n}"
        proj.mkdir(parents=True)
        (proj / f"{sid}.jsonl").write_text("\n".join(lines) + "\n")
    store = Store(FakeGateway(), claude_dir=str(tmp_path))
    store.refresh()
    assert len(store.all_sessions()) == 20
    with store.lock:
        start = time.perf_counter()
        everything = timeline.build(store, None)
        errors = timeline.build(store, None, "is:error assertion")
        words = timeline.build(store, None, "pytest test_42")
        took = (time.perf_counter() - start) / 3
        items = viewmodel.palette(store)
    assert everything["total"] >= 20 * 1000 and len(everything["entries"]) == timeline.LIMIT
    assert errors["matched"] == 20 * 4 and words["matched"] > 0
    assert len(items) == 20 + 1                                    # each session, and their one folder
    assert took < 0.5, f"a timeline search took {took * 1000:.0f} ms"


def test_a_search_sorts_and_filters_outside_the_store_lock(monkeypatch):
    """timeline.query() holds the lock only while it collects entries, and finds what build() finds."""
    import threading
    from terminall.demo import build_demo, remove_demo_files
    store, _ = build_demo()
    try:
        store.refresh()
        free = []
        real = timeline.finish

        def finish(*a, **k):
            t = threading.Thread(target=lambda: free.append(store.lock.acquire(timeout=1) and (store.lock.release() or True)))
            t.start(); t.join()
            return real(*a, **k)
        monkeypatch.setattr(timeline, "finish", finish)
        result = timeline.query(store, None, "is:error")
        monkeypatch.setattr(timeline, "finish", real)
        with store.lock:
            expected = timeline.build(store, None, "is:error")
        assert free == [True]
        assert [e["id"] for e in result["entries"]] == [e["id"] for e in expected["entries"]] and result["matched"]
    finally:
        remove_demo_files()


# ---------------------------------------------------------------- commands recorded by zsh
def test_the_demo_shows_recorded_commands_in_the_row_and_in_all_sessions(demo):
    store, _ = demo
    with store.lock:
        row = timeline.build(store, "term:ttys005", "is:terminal")
        everything = timeline.build(store, None, "is:terminal")
        dev_server = timeline.build(store, "term:ttys004")
    recorded = [e for e in row["entries"] if e["id"].startswith("zsh|")]
    assert [(e["title"], e["status"]) for e in recorded] == [
        ("git diff --stat", "Exit 0 · 1s"), ("npm run build -- --no-minify", "Exit 0 · 22s"),
        ("npm run build", "Exit 1 · 18s"), ("npm ci", "Exit 0 · 41s")]
    assert all(e["folder"] == "~/terminall-demo/docs-site" and e["project"] == "docs-site" and e["session"] == "⌨ shell"
               and e["key"] == "term:ttys005" for e in recorded)
    assert {e["id"] for e in recorded} <= {e["id"] for e in everything["entries"]}
    assert any("commands zsh recorded" in n for n in row["notes"])
    assert any("Only polling data" in n for n in dev_server["notes"])          # the dev server's shell doesn't record


def test_failed_command_filter_and_searching_commands_and_folders(demo):
    store, _ = demo
    with store.lock:
        failed = timeline.build(store, None, "is:failed-command")
        errors = timeline.build(store, None, "is:error")
        failed_alias = timeline.build(store, None, "is:failed")
        by_text = timeline.build(store, None, "no-minify")
        by_folder = timeline.build(store, None, "is:terminal ~/terminall-demo/docs-site")
    assert [(e["title"], e["failed"], e["kind"]) for e in failed["entries"]] == [("npm run build", True, "terminal")]
    assert {e["kind"] for e in errors["entries"]} == {"error"} and errors["entries"] == failed_alias["entries"]
    assert [e["title"] for e in by_text["entries"]] == ["npm run build -- --no-minify"]
    assert len(by_folder["entries"]) == 4


def shell_store(commands, live=None, terms=None):
    from terminall.shell.history import Command, Shell
    store = Store(FakeGateway(), claude_dir="/nonexistent")
    shell = Shell("1-100-1", 100, "ttys004", time.time() - 600)
    store.shell_commands = [Command(shell, *c) for c in commands]
    store.shell_live = live if live is not None else {shell.id: "ttys004"}
    store.terms = terms if terms is not None else [dict(tty="ttys004", label="api", cwd="/tmp", idle=True)]
    return store


def test_a_running_command_keeps_its_id_when_it_finishes():
    now = time.time()
    store = shell_store([(1, now - 30, "/tmp", "npm test")])
    with store.lock:
        running = timeline.build(store, "term:ttys004", now=now)["entries"]
    store.shell_commands[0].finished, store.shell_commands[0].status = now - 2, 3
    with store.lock:
        done = timeline.build(store, "term:ttys004", now=now)["entries"]
    assert [(e["status"], e["failed"]) for e in running] == [("running · 30s", False)]
    assert [(e["status"], e["failed"]) for e in done] == [("Exit 3 · 28s", True)]
    assert running[0]["id"] == done[0]["id"] == "zsh|1-100-1|1"


def test_unknown_statuses_and_records_of_closed_shells():
    now = time.time()
    cmds = [(1, now - 90, "/tmp", "ssh box"), (2, now - 60, "/tmp", "ls", "-", now - 59, 0),
            (3, now - 30, "/tmp", "", "u")]
    open_store = shell_store(cmds)
    closed = shell_store(cmds, live={}, terms=[])
    with open_store.lock:
        entries = timeline.build(open_store, None, now=now)["entries"]
    assert [(e["title"], e["status"]) for e in entries] == [
        ("(zsh didn't pass the command text)", "running · 30s"), ("ls", "Exit 0 · 1s"),
        ("ssh box", "Exit status unknown")]                     # a later command started: its end was missed
    with closed.lock:
        gone = timeline.build(closed, None, now=now)["entries"]
        row = timeline.build(closed, "term:ttys004", now=now)["entries"]
    assert [e["status"] for e in gone] == ["Exit status unknown", "Exit 0 · 1s", "Exit status unknown"]
    assert {e["session"] for e in gone} == {"⌨ zsh · ttys004"} and row == []


def test_command_text_is_shown_literally_with_control_characters_neutralised():
    now = time.time()
    store = shell_store([(1, now - 5, "/tmp/\x1b[31mred", "echo '\x1b]0;pwned\x07' \u202eevil\nline 2\ttab", "-", now, 0)])
    with store.lock:
        (e,) = timeline.build(store, None, now=now)["entries"]
    assert "\x1b" not in e["title"] + e["detail"] + e["folder"] and "\u202e" not in e["detail"]
    assert e["detail"] == "echo '\\x1b]0;pwned\\x07' \\u202eevil\nline 2\ttab"
    assert e["title"] == "echo '\\x1b]0;pwned\\x07' \\u202eevil line 2 tab" and e["folder"] == "/tmp/\\x1b[31mred"
    assert timeline.literal("plain 'quotes' \"and\" ü") == "plain 'quotes' \"and\" ü"
