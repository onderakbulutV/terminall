"""The zsh integration's reader (shell/history.py), the setting and the CLI that prints the script.
Everything here is synthetic: record files written by the tests, no zsh (see test_zsh_integration.py)."""
import os
import subprocess
import time

import pytest

from terminall import cli, config
from terminall.shell import history_dir, zsh_integration
from terminall.shell import history as h

NOW = time.time()
SID = f"{int(NOW) - 600}-4242-77"


def header(sid=SID, pid=4242, tty="ttys004", start=NOW - 600, seg=1):
    return f"T1\tH\t{sid}\t{pid}\t{tty}\t{start}\t{seg}\n"


def start(seq, ts, text, cwd="/Users/me/proj", flags="-"):
    return f"T1\tS\t{seq}\t{ts}\t{flags}\t{h.escape(cwd)}\t{h.escape(text)}\n"


def finish(seq, ts, status):
    return f"T1\tF\t{seq}\t{ts}\t{status}\n"


def write(folder, text, sid=SID, seg=1, mode="a"):
    path = folder / f"{sid}.{seg}.log"
    with open(path, mode, encoding="utf-8") as fh:
        fh.write(text)
    return path


@pytest.fixture
def folder(tmp_path):
    d = tmp_path / "shell"
    d.mkdir()
    return d


def test_escaping_round_trips_tabs_newlines_quotes_and_unicode():
    for text in ["a\tb", "line 1\nline 2\r\n", "say 'hi' \"there\"", "ü € 日本 🙂", "back\\slash \\n literal", "\\", ""]:
        assert h.unescape(h.escape(text)) == text
        assert "\t" not in h.escape(text) and "\n" not in h.escape(text)


def test_starts_and_finishes_pair_by_shell_and_sequence(folder):
    write(folder, header() + start(1, NOW - 60, "make test", "/Users/me/a\tb") + finish(1, NOW - 50, 2)
          + start(2, NOW - 40, "for i in 1 2\ndo echo $i\ndone"))
    r = h.HistoryReader(str(folder))
    c1, c2 = r.read()
    assert (c1.text, c1.cwd, c1.status, c1.finished, c1.seq) == ("make test", "/Users/me/a\tb", 2, NOW - 50, 1)
    assert c1.shell == h.Shell(SID, 4242, "ttys004", NOW - 600)
    assert c2.text == "for i in 1 2\ndo echo $i\ndone" and c2.status is None and c2.finished is None


def test_repeated_reads_return_each_command_once_and_pick_up_finishes(folder):
    path = write(folder, header() + start(1, NOW - 30, "sleep 20"))
    r = h.HistoryReader(str(folder))
    assert [c.status for c in r.read()] == [None]
    assert [c.status for c in r.read()] == [None]               # nothing new: same single command
    write(folder, finish(1, NOW - 10, 0))
    write(folder, start(1, NOW - 30, "sleep 20"))                # the same record again counts once
    cmds = r.read()
    assert len(cmds) == 1 and cmds[0].status == 0 and os.path.getsize(path) > 0


def test_a_partial_last_line_waits_for_the_rest(folder):
    whole = start(1, NOW - 5, "echo done")
    write(folder, header() + whole[:15])
    r = h.HistoryReader(str(folder))
    assert r.read() == [] and r.skipped == 0
    write(folder, whole[15:])
    assert [c.text for c in r.read()] == ["echo done"]


def test_malformed_and_oversized_lines_are_skipped(folder):
    huge = "x" * (h.MAX_RECORD + 10)
    write(folder, header() + "garbage\n" + "T9\tS\t1\t2\t-\t/\tls\n" + "T1\tS\tone\t2\t-\t/\tls\n"
          + start(2, NOW - 9, huge) + start(3, NOW - 8, "ok") + "T1\tF\t3\tnot-a-time\t0\n")
    r = h.HistoryReader(str(folder))
    assert [c.text for c in r.read()] == ["ok"] and r.skipped == 5


def test_an_oversized_line_without_its_end_yet_is_skipped_across_reads(folder):
    write(folder, header() + "T1\tS\t1\t" + "y" * (h.MAX_RECORD + 5))
    r = h.HistoryReader(str(folder))
    assert r.read() == []
    write(folder, "still the same line\n" + start(2, NOW - 3, "after"))
    assert [c.text for c in r.read()] == ["after"]


def test_a_replaced_or_truncated_file_is_read_again(folder):
    write(folder, header() + start(1, NOW - 50, "old") + finish(1, NOW - 49, 0))
    r = h.HistoryReader(str(folder))
    assert [c.text for c in r.read()] == ["old"]
    write(folder, header() + start(1, NOW - 20, "new"), mode="w")       # truncated and written again
    assert [c.text for c in r.read()] == ["new"]
    tmp = folder / "replacement"
    tmp.write_text(header() + start(1, NOW - 10, "replaced"))
    os.replace(tmp, folder / f"{SID}.1.log")                            # a different inode, same name
    assert [c.text for c in r.read()] == ["replaced"]


def test_rotation_keeps_pairs_across_segments_and_deletion_drops_records(folder):
    write(folder, header() + start(1, NOW - 50, "long build"))
    r = h.HistoryReader(str(folder))
    assert r.read()[0].status is None
    write(folder, header(seg=2) + finish(1, NOW - 20, 0) + start(2, NOW - 19, "ls") + finish(2, NOW - 18, 0), seg=2)
    assert [(c.text, c.status) for c in r.read()] == [("long build", 0), ("ls", 0)]
    os.remove(folder / f"{SID}.1.log")
    assert [c.text for c in r.read()] == ["ls"]
    for f in folder.iterdir():
        os.remove(f)
    folder.rmdir()                                                      # everything deleted, folder too
    assert r.read() == []


def test_several_shells_write_their_own_files(folder):
    other = f"{int(NOW) - 300}-5151-9"
    write(folder, header() + start(1, NOW - 40, "a") + finish(1, NOW - 39, 0))
    write(folder, header(sid=other, pid=5151, tty="ttys009") + start(1, NOW - 35, "b") + finish(1, NOW - 34, 1),
          sid=other)
    write(folder, start(2, NOW - 30, "c"))
    cmds = h.HistoryReader(str(folder)).read()
    assert [(c.text, c.shell.tty, c.seq) for c in cmds] == [("a", "ttys004", 1), ("b", "ttys009", 1), ("c", "ttys004", 2)]
    (folder / "notes.txt").write_text("not a record file")             # other files are ignored
    assert len(h.HistoryReader(str(folder)).read()) == 3


def test_memory_stays_bounded(folder, monkeypatch):
    monkeypatch.setattr(h, "MAX_COMMANDS", 10)
    write(folder, header() + "".join(start(i, NOW - 100 + i, f"cmd {i}") + finish(i, NOW - 100 + i, 0)
                                     for i in range(1, 40)))
    r = h.HistoryReader(str(folder))
    cmds = r.read(since=NOW - 3600)
    assert [c.seq for c in cmds] == list(range(30, 40))
    assert sum(len(s.starts) for s in r._sources.values()) == 10
    assert r.read(since=NOW - 65) == [c for c in r.commands() if c.started >= NOW - 65]   # the window applies too
    assert all(c.started >= NOW - 65 for c in r.commands())


def test_each_refresh_reads_a_bounded_amount(folder, monkeypatch):
    monkeypatch.setattr(h, "READ_BUDGET", 400)
    write(folder, header() + "".join(start(i, NOW - 100 + i, f"command number {i}") for i in range(1, 30)))
    r = h.HistoryReader(str(folder))
    first = len(r.read())
    assert 0 < first < 29
    while len(r.read()) > first:
        first = len(r.commands())
    assert len(r.commands()) == 29


def test_prune_removes_old_closed_segments_and_keeps_active_ones(folder):
    old = NOW - h.RETENTION - 60
    for seg in (1, 2):
        p = write(folder, header(seg=seg) + start(seg, NOW - 10, "x"), seg=seg)
        os.utime(p, (old, old))
    gone = f"{int(NOW) - 900}-6161-1"
    p = write(folder, header(sid=gone, pid=6161) + start(1, NOW - 10, "y"), sid=gone)
    os.utime(p, (old, old))
    fresh = write(folder, header(sid=f"{int(NOW)}-7171-1", pid=7171) + start(1, NOW, "z"), sid=f"{int(NOW)}-7171-1")
    r = h.HistoryReader(str(folder))
    r.read()
    removed = r.prune(lambda shell: shell.pid == 4242, NOW)
    names = sorted(os.path.basename(p) for p in removed)
    assert names == sorted([f"{SID}.1.log", f"{gone}.1.log"])   # the open shell's current segment stays
    assert (folder / f"{SID}.2.log").exists() and fresh.exists()


def test_live_shells_are_verified_by_tty_process_and_start():
    s = h.Shell("a", 100, "ttys004", NOW - 300)
    reused_tty = h.Shell("b", 101, "ttys005", NOW - 900)
    after_exec = h.Shell("c", 100, "ttys004", NOW - 60)
    procs = {100: ("ttys004", "zsh", 305), 101: ("ttys005", "zsh", 30), 102: ("ttys006", "zsh", 10)}
    live = h.live_shells([s, reused_tty, after_exec], procs, NOW)
    assert live == {"c": "ttys004"}           # exec zsh: the newer instance of the pid; pid 101 started later
    assert h.live_shells([s], {100: ("ttys009", "zsh", 305)}, NOW) == {}       # another tty
    assert h.live_shells([s], {100: ("ttys004", "vim", 305)}, NOW) == {}       # not a zsh any more
    assert h.live_shells([s], {}, NOW) == {}


# ---------------------------------------------------------------- setting, CLI, packaging
def test_the_setting_is_off_by_default_and_read_from_the_config_file(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "SHELL_HISTORY", config.SHELL_HISTORY)
    assert config.SHELL_HISTORY is False
    path = tmp_path / "config.toml"
    path.write_text("[shell_history]\nenabled = true\n")
    assert config.load_file(str(path)) == [] and config.SHELL_HISTORY is True
    path.write_text("[shell_history]\nenabled = \"yes\"\n")
    assert "shell_history.enabled" in config.load_file(str(path))[0]


def test_the_folder_follows_the_environment(monkeypatch, tmp_path):
    monkeypatch.delenv("TERMINALL_HISTORY_DIR", raising=False)
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path))
    assert history_dir() == str(tmp_path / "terminall" / "shell")
    monkeypatch.setenv("TERMINALL_HISTORY_DIR", "/somewhere/else")
    assert history_dir() == "/somewhere/else"


def test_the_cli_prints_the_packaged_script_and_nothing_else(capsys, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "CONFIG_PATH", str(tmp_path / "none.toml"))      # not the user's settings
    monkeypatch.setattr(cli, "run_window", lambda *a, **k: pytest.fail("the dashboard started"))
    cli.main(["--print-zsh-integration"])
    out = capsys.readouterr().out
    assert out == zsh_integration() and out.startswith("# terminALL zsh integration")
    assert "add-zsh-hook preexec _terminall_preexec" in out


def test_the_script_is_package_data():
    import tomllib
    root = os.path.dirname(os.path.dirname(__file__))
    with open(os.path.join(root, "pyproject.toml"), "rb") as fh:
        data = tomllib.load(fh)
    assert data["tool"]["setuptools"]["package-data"]["terminall.shell"] == ["*.zsh"]


def test_a_noninteractive_zsh_sourcing_the_script_records_nothing(tmp_path):
    if not os.path.exists("/bin/zsh"):
        pytest.skip("zsh is not installed")
    script = os.path.join(os.path.dirname(h.__file__), "terminall.zsh")
    env = {"PATH": "/usr/bin:/bin", "HOME": str(tmp_path), "TERMINALL_HISTORY_DIR": str(tmp_path / "hist")}
    r = subprocess.run(["/bin/zsh", "-c", f"source {script!r}; true; false; print -r -- ${{+_terminall_id}}"],
                       env=env, capture_output=True, text=True, timeout=10, stdin=subprocess.DEVNULL)
    assert r.stdout.strip() == "0" and r.stderr == ""
    assert not (tmp_path / "hist").exists() and r.returncode == 0
