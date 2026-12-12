import io
import sys

from terminall.cli import restart_argv, set_terminal_title


class Tty(io.StringIO):
    def isatty(self):
        return True


def test_title_is_set_on_a_terminal_and_skipped_when_piped(monkeypatch):
    out = Tty()
    monkeypatch.setattr(sys, "__stdout__", out)
    set_terminal_title("terminALL")
    set_terminal_title("")
    assert out.getvalue() == "\033]0;terminALL\007\033]0;\007"
    piped = io.StringIO()
    monkeypatch.setattr(sys, "__stdout__", piped)
    set_terminal_title("terminALL")
    assert piped.getvalue() == ""


def test_restart_runs_the_same_command_line_again(monkeypatch):
    monkeypatch.delenv("TERMINALL_LAUNCHER", raising=False)
    monkeypatch.setattr(sys, "orig_argv", ["Python", "-X", "dev", "-m", "terminall", "--interval", "2"])
    assert restart_argv() == [sys.executable, "-X", "dev", "-m", "terminall", "--interval", "2"]


def test_relaunch_starts_a_detached_copy(monkeypatch):
    import subprocess
    from terminall import cli
    monkeypatch.delenv("TERMINALL_LAUNCHER", raising=False)
    started = []
    monkeypatch.setattr(sys, "orig_argv", [sys.executable, "-m", "terminall", "--app"])
    monkeypatch.setattr(subprocess, "Popen", lambda args, **kw: started.append((args, kw)))
    cli.relaunch()
    (args, kw), = started
    assert args == [sys.executable, "-m", "terminall", "--app"]
    assert kw["start_new_session"] and kw["stdin"] == subprocess.DEVNULL


def test_the_old_window_process_always_ends(monkeypatch):
    """After /restart the old process ends even if its window never closes."""
    from terminall.desktop import window
    ended = []
    monkeypatch.setattr(window.time, "sleep", lambda s: None)
    monkeypatch.setattr(window.os, "_exit", lambda code: ended.append(code))
    window._exit_after(window.RESTART_GRACE, demo=False)
    assert ended == [0]


def test_restart_from_a_clone_goes_through_its_launcher_so_new_requirements_are_installed(monkeypatch, tmp_path):
    launcher = tmp_path / "terminall"
    launcher.write_text("#!/bin/zsh\n")
    launcher.chmod(0o755)
    monkeypatch.setenv("TERMINALL_LAUNCHER", str(launcher))
    monkeypatch.setattr(sys, "orig_argv", ["Python", "-m", "terminall", "--app"])
    assert restart_argv() == [str(launcher), "--app"]
    monkeypatch.setattr(sys, "orig_argv", ["/x/bin/terminall", "--app"])          # pipx: its own entry point
    assert restart_argv() == [sys.executable, "--app"]
    launcher.unlink()                                                             # gone: the interpreter, as before
    monkeypatch.setattr(sys, "orig_argv", ["Python", "-m", "terminall", "--app"])
    assert restart_argv() == [sys.executable, "-m", "terminall", "--app"]
