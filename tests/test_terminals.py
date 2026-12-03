import os
import threading
import time

import pytest

from terminall import config, timeline
from terminall import store as store_module
from terminall.shell import history as h
from terminall.store import Store
from terminall.system.processes import etime_sec
from terminall.terminals import apply_screen, short_cmd

from conftest import FakeGateway


def term(idle, screen, cmd="sleep 2", title="", cwd="/Users/me/proj"):
    return dict(tty="ttys005", idle=idle, cmd=cmd, title=title, cwd=cwd, screen=screen)


def test_elapsed_time_parsing():
    assert etime_sec("05") == 5
    assert etime_sec("01:02") == 62
    assert etime_sec("2-03:00:00") == 2 * 86400 + 3 * 3600
    assert etime_sec("bad") == 0


def test_short_cmd_keeps_only_path_basenames():
    assert short_cmd("/opt/homebrew/bin/node /Users/me/app/node_modules/.bin/vite --port 3000") == \
        "node vite --port 3000"


def test_running_command_is_read_from_the_prompt_line():
    t = term(False, ["me@mac proj % cd '/Users/me/proj' && while true; do echo tick; done", "tick", "tick"])
    apply_screen(t)
    assert t["cmd"] == "while true; do echo tick; done"   # leading `cd … &&` dropped
    assert t["typed"] is True
    assert t["last"] == "tick"
    assert t["label"] == "proj"                            # generic/empty title falls back to the folder


def test_idle_terminal_remembers_its_last_command():
    t = term(True, ["me@mac proj % ls", "a.txt", "me@mac proj % "], cmd="", title="api server")
    apply_screen(t)
    assert t["last_cmd"] == "ls"
    assert t["last"] == "a.txt"
    assert t["label"] == "api server"


# ---------------------------------------------------------------- commands recorded by zsh (shell history)
T0 = float(int(time.time()))  # "now" for the synthetic shells, held still while a test runs


class Records:
    """Writes record files the way terminall.zsh does, for one shell instance."""

    def __init__(self, folder, pid, tty, started):
        self.shell = h.Shell(f"{int(started)}-{pid}-1", pid, tty, started)
        self.path = os.path.join(folder, f"{self.shell.id}.1.log")
        self._add(f"T1\tH\t{self.shell.id}\t{pid}\t{tty}\t{started}\t1")

    def _add(self, line):
        with open(self.path, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")

    def start(self, seq, ts, text, cwd="/Users/me/proj"):
        self._add(f"T1\tS\t{seq}\t{ts}\t-\t{h.escape(cwd)}\t{h.escape(text)}")

    def finish(self, seq, ts, status):
        self._add(f"T1\tF\t{seq}\t{ts}\t{status}")


def row(tty, cmd="", run=0, parent=None, label=None):
    return dict(tty=tty, idle=not cmd, cmd=cmd, run_sec=run, parent=parent, label=label or tty, title="", window="",
                cwd="/Users/me/proj", screen=[], known=True, last="", last_cmd="", open_sec=600, fg_pid=None,
                shell_pid=0)


@pytest.fixture
def shells(tmp_path, monkeypatch):
    """A store reading zsh records from a temporary folder, with made-up processes: pid -> (tty, name, age)."""
    folder = tmp_path / "records"
    folder.mkdir()
    (tmp_path / "sessions").mkdir()
    (tmp_path / "projects").mkdir()
    monkeypatch.setenv("TERMINALL_HISTORY_DIR", str(folder))
    monkeypatch.setattr(config, "SHELL_HISTORY", True)
    procs = {}
    monkeypatch.setattr(store_module, "process_ages", lambda pids: {p: procs[p] for p in pids if p in procs})
    monkeypatch.setattr(store_module.time, "time", lambda: T0)
    store = Store(FakeGateway(), claude_dir=str(tmp_path), recent_hours=24)
    store.project_of = lambda folder: os.path.basename(folder.rstrip("/"))
    return store, str(folder), procs


def poll(store, *rounds):
    """Feeds terminal scans to the store as if polling saw them at these times: (ts, [terms])."""
    for ts, terms in rounds:
        with store.lock:
            store._update_terms([dict(t) for t in terms], ts)


def ingest(store):
    commands, live, projects = store._read_shell_history()
    with store.lock:
        store.shell_commands, store.shell_live, store.shell_projects = commands, live, projects


def entries(store, key=None, query="is:terminal"):
    with store.lock:
        return timeline.build(store, key, query, now=T0)


def test_a_command_seen_by_both_sources_shows_once(shells):
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    z = Records(folder, 100, "ttys004", T0 - 800)
    z.start(1, T0 - 100, "npm test", "/Users/me/api")
    z.finish(1, T0 - 88, 1)
    poll(store, (T0 - 200, [row("ttys004")]),
         (T0 - 98, [row("ttys004", "npm test", 2, parent=100)]),
         (T0 - 86, [row("ttys004")]))                       # polling noticed it 2 s after it ended
    assert [x["kind"] for x in store.flow_extra] == ["tstart", "tdone"]        # the feed keeps what polling saw
    ingest(store)
    data = entries(store, "term:ttys004")
    assert [(e["title"], e["status"], e["folder"], e["project"]) for e in data["entries"]] == [
        ("npm test", "Exit 1 · 12s", "/Users/me/api", "api")]
    assert entries(store, None)["matched"] == 1
    assert "commands zsh recorded" in data["notes"][0]


def test_the_same_command_twice_in_quick_succession_is_two_entries(shells):
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    z = Records(folder, 100, "ttys004", T0 - 800)
    for seq, ts in ((1, T0 - 10.0), (2, T0 - 9.5)):
        z.start(seq, ts, "make")
        z.finish(seq, ts + 0.2, 0)
    poll(store, (T0 - 60, [row("ttys004")]), (T0 - 8, [row("ttys004", "make", 2, parent=100)]),
         (T0 - 5, [row("ttys004")]))                        # polling saw one run, at most
    ingest(store)
    found = entries(store, "term:ttys004")["entries"]
    assert [(e["title"], e["status"]) for e in found] == [("make", "Exit 0 · 0s")] * 2
    assert len({e["id"] for e in found}) == 2


def test_an_instrumented_and_a_plain_shell_side_by_side(shells):
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    procs[200] = ("ttys005", "zsh", 900)                     # sourced nothing: no records
    z = Records(folder, 100, "ttys004", T0 - 800)
    z.start(1, T0 - 60, "cargo build")
    z.finish(1, T0 - 30, 0)
    poll(store, (T0 - 300, [row("ttys004"), row("ttys005")]),
         (T0 - 58, [row("ttys004", "cargo build", 2, parent=100), row("ttys005", "sleep 9", 1, parent=200)]),
         (T0 - 28, [row("ttys004"), row("ttys005")]))
    ingest(store)
    plain = entries(store, "term:ttys005")
    assert [e["title"] for e in plain["entries"]] == ["finished: sleep 9 · 31s", "started: sleep 9"]
    assert any("Only polling data" in n for n in plain["notes"])
    everything = entries(store, None)
    assert [e["title"] for e in everything["entries"]] == ["finished: sleep 9 · 31s", "started: sleep 9", "cargo build"]
    assert any("1 terminal with only polling data" in n for n in everything["notes"])


def test_a_nested_plain_shell_keeps_its_polling_entries(shells):
    """bash started from a recording zsh: the zsh records `bash` until it ends, but the commands run inside
    it are only seen by polling, and stay, because their parent is bash, not the zsh."""
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    z = Records(folder, 100, "ttys004", T0 - 800)
    z.start(1, T0 - 120, "bash")
    poll(store, (T0 - 130, [row("ttys004")]),
         (T0 - 100, [row("ttys004", "ls -R", 1, parent=300)]),
         (T0 - 90, [row("ttys004")]))                      # bash is a shell: polling shows it idle
    ingest(store)
    titles = [(e["title"], e["status"]) for e in entries(store, "term:ttys004")["entries"]]
    assert titles == [("finished: ls -R · 11s", ""), ("started: ls -R", ""), ("bash", "running · 2m 0s")]


def test_a_reused_tty_does_not_inherit_old_records(shells):
    store, folder, procs = shells
    old = Records(folder, 90, "ttys004", T0 - 5000)          # a shell that closed; its pid is gone
    old.start(1, T0 - 4000, "vim notes.md")
    old.start(2, T0 - 3000, "ssh build-box")                 # the window was closed while this ran
    procs[150] = ("ttys004", "zsh", 100)                     # a new, plain shell on the same tty
    poll(store, (T0 - 50, [row("ttys004")]))
    ingest(store)
    assert store.shell_live == {}
    assert entries(store, "term:ttys004")["entries"] == []
    found = entries(store, None)["entries"]
    assert [(e["title"], e["status"], e["session"], e["key"]) for e in found] == [
        ("ssh build-box", "Exit status unknown", "⌨ zsh · ttys004", f"zsh:{old.shell.id}"),
        ("vim notes.md", "Exit status unknown", "⌨ zsh · ttys004", f"zsh:{old.shell.id}")]
    procs[90] = ("ttys004", "zsh", 30)                       # pid 90 again, but started after the records
    ingest(store)
    assert store.shell_live == {}


def test_after_a_restart_the_open_shells_records_are_read_again_once(shells, tmp_path):
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    z = Records(folder, 100, "ttys004", T0 - 800)
    z.start(1, T0 - 300, "git pull")
    z.finish(1, T0 - 297, 0)
    z.start(2, T0 - 20, "npm run dev")
    poll(store, (T0 - 600, [row("ttys004")]))
    ingest(store)
    first = entries(store, "term:ttys004")["entries"]
    fresh = Store(FakeGateway(), claude_dir=str(tmp_path), recent_hours=24)      # terminALL started again
    fresh.project_of = store.project_of
    poll(fresh, (T0 - 1, [row("ttys004", "npm run dev", 19, parent=100)]))
    ingest(fresh)
    ingest(fresh)
    again = entries(fresh, "term:ttys004")["entries"]
    assert [(e["id"], e["title"], e["status"]) for e in again] == [(e["id"], e["title"], e["status"]) for e in first]
    assert [e["status"] for e in again] == ["running · 20s", "Exit 0 · 3s"]


def test_with_the_setting_off_nothing_is_read(shells, monkeypatch):
    store, folder, procs = shells
    Records(folder, 100, "ttys004", T0 - 800).start(1, T0 - 5, "ls")
    monkeypatch.setattr(config, "SHELL_HISTORY", False)
    monkeypatch.setattr(h.HistoryReader, "read", lambda *a: pytest.fail("records were read"))
    monkeypatch.setattr(store_module, "process_ages", lambda pids: pytest.fail("ps was run"))
    assert store._read_shell_history() == ([], {}, {})
    assert entries(store, None)["notes"] == []


def test_records_are_read_outside_the_store_lock(shells, monkeypatch):
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    Records(folder, 100, "ttys004", T0 - 800).start(1, T0 - 5, "ls")
    monkeypatch.setattr(store, "_scan_terminals", lambda: [row("ttys004")])
    free = []
    real = h.HistoryReader.read

    def read(self, since=0.0):
        t = threading.Thread(target=lambda: free.append(store.lock.acquire(timeout=1) and (store.lock.release() or True)))
        t.start()
        t.join()
        return real(self, since)
    monkeypatch.setattr(h.HistoryReader, "read", read)
    store.refresh()
    assert free == [True] and [c.text for c in store.shell_commands] == ["ls"]
    assert store.shell_live == {f"{int(T0 - 800)}-100-1": "ttys004"}


def test_polling_stays_for_a_shell_that_stopped_recording(shells):
    """After terminall-history-disable (or pause) the shell's last record is finished, so what polling sees
    later in that shell is still shown."""
    store, folder, procs = shells
    procs[100] = ("ttys004", "zsh", 900)
    z = Records(folder, 100, "ttys004", T0 - 800)
    z.start(1, T0 - 300, "terminall-history-disable")
    z.finish(1, T0 - 300, 0)
    poll(store, (T0 - 400, [row("ttys004")]), (T0 - 100, [row("ttys004", "sleep 60", 1, parent=100)]),
         (T0 - 40, [row("ttys004")]))
    ingest(store)
    assert [e["title"] for e in entries(store, "term:ttys004")["entries"]] == [
        "finished: sleep 60 · 1m 1s", "started: sleep 60", "terminall-history-disable"]
