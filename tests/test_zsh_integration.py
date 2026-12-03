"""terminall.zsh in a real interactive zsh, on a pseudo-terminal, with a temporary ZDOTDIR and HOME so
none of the developer's startup files, history or records are used. Each command waits for the next
prompt, which shows its $?: <P:status>, and for the line editor to be ready. Skipped when zsh isn't
installed."""
import glob
import os
import pty
import re
import select
import signal
import time

import pytest

from terminall.shell import history as h

ZSH = "/bin/zsh"
SCRIPT = os.path.join(os.path.dirname(h.__file__), "terminall.zsh")
PROMPT = re.compile(rb"<P:(\d+)>")
READY = b"\x1b[?2004h"     # the line editor turns bracketed paste on once it reads: typing earlier can be lost

pytestmark = pytest.mark.skipif(not os.path.exists(ZSH), reason="zsh is not installed")


class Shell:
    def __init__(self, tmp_path, before="", after="", sources=1, hist=None):
        self.home = tmp_path / "home"
        self.home.mkdir(exist_ok=True)
        self.hist = str(hist or tmp_path / "records")
        (self.home / ".zshrc").write_text(
            f"{before}\nPS1='<P:%?>'\nunsetopt prompt_sp\n" + f"source {SCRIPT!r}\n" * sources + f"{after}\n")
        env = {"HOME": str(self.home), "ZDOTDIR": str(self.home), "TERMINALL_HISTORY_DIR": self.hist,
               "PATH": "/usr/bin:/bin", "TERM": "dumb", "LANG": "en_US.UTF-8"}
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(self.home)
            os.execve(ZSH, [ZSH, "-i"], env)
        self.buf = b""
        self.prompt()

    def prompt(self, timeout=10.0) -> tuple[int, str]:
        end = time.time() + timeout
        while time.time() < end:
            m = PROMPT.search(self.buf)
            if m and READY in self.buf[m.end():]:
                out, self.buf = self.buf[:m.start()], b""
                return int(m.group(1)), out.decode("utf-8", "replace")
            self._read(0.1)
        raise TimeoutError(self.buf)

    def _read(self, wait: float) -> bytes:
        if not select.select([self.fd], [], [], wait)[0]:
            return b""
        try:
            data = os.read(self.fd, 65536)
        except OSError:
            return b""
        self.buf += data
        return data

    def run(self, cmd: str, timeout=10.0) -> tuple[int, str]:
        os.write(self.fd, cmd.encode() + b"\r")
        return self.prompt(timeout)

    def start(self, cmd: str, seq: int):
        """Starts a command without waiting for the prompt; returns once zsh recorded its start."""
        os.write(self.fd, cmd.encode() + b"\r")
        end = time.time() + 10
        while not any(c.seq == seq and c.text == cmd for c in self.commands()):
            assert time.time() < end, f"{cmd!r} wasn't recorded"
            self._read(0.05)
        self.buf = b""

    def commands(self):
        return h.HistoryReader(self.hist).read()

    def raw(self) -> list[str]:
        out = []
        for p in sorted(glob.glob(os.path.join(self.hist, "*.log"))):
            with open(p, encoding="utf-8") as fh:
                out += fh.read().splitlines()
        return out

    def close(self):
        try:
            os.kill(self.pid, signal.SIGKILL)
            os.waitpid(self.pid, 0)
        except OSError:
            pass
        os.close(self.fd)


@pytest.fixture
def make(tmp_path):
    shells = []

    def factory(**kw):
        s = Shell(tmp_path, **kw)
        shells.append(s)
        return s
    yield factory
    for s in shells:
        s.close()


def test_sourcing_twice_registers_each_hook_once(make, tmp_path):
    z = make(sources=2)
    _, out = z.run("print -r -- ${(j:,:)preexec_functions} ${(j:,:)precmd_functions}")
    assert "_terminall_preexec _terminall_precmd" in out
    z.run(f"source {SCRIPT!r}")                       # a reloaded .zshrc keeps the shell's numbering
    _, out = z.run("print -r -- ${(j:,:)preexec_functions} $_terminall_seq")
    assert "_terminall_preexec 3" in out
    cmds = z.commands()
    assert [c.seq for c in cmds] == [1, 2, 3] and len({c.shell.id for c in cmds}) == 1
    shell = cmds[0].shell
    assert shell.pid == z.pid and shell.tty.startswith("ttys") and abs(shell.started - time.time()) < 60


def test_fast_commands_builtins_and_multiline_input(make, tmp_path):
    z = make()
    (tmp_path / "sub dir").mkdir()
    assert z.run("true")[0] == 0
    assert z.run("false")[0] == 1
    z.run(f"cd {str(tmp_path / 'sub dir')!r}")
    z.run("for i in 1 2; do\necho $i\ndone")
    z.run("print -r -- \"q'uote\" 'ü€🙂' '\\x'")
    cmds = z.commands()
    assert [(c.text, c.status) for c in cmds] == [
        ("true", 0), ("false", 1), (f"cd {str(tmp_path / 'sub dir')!r}", 0),
        ("for i in 1 2; do\necho $i\ndone", 0), ("print -r -- \"q'uote\" 'ü€🙂' '\\x'", 0)]
    assert os.path.realpath(cmds[2].cwd) == os.path.realpath(z.home)                   # where cd started
    assert os.path.realpath(cmds[3].cwd) == os.path.realpath(tmp_path / "sub dir")
    assert all(c.finished >= c.started for c in cmds) and all(c.flags == "-" for c in cmds)


def test_pipelines_background_and_suspended_jobs(make):
    z = make()
    assert z.run("false | true")[0] == 0
    z.run("setopt pipe_fail")
    assert z.run("false | true")[0] == 1               # the status zsh reports, with PIPE_FAIL
    z.run("unsetopt pipe_fail")
    z.run("sleep 1 &")                                 # control comes back at once: status 0
    z.run("wait")
    z.start("sleep 2", 7)
    time.sleep(0.3)
    os.write(z.fd, b"\x1a")                            # Ctrl+Z
    suspended = z.prompt()[0]
    assert suspended in (146, 148)                     # 128 + SIGTSTP
    assert z.run("fg", timeout=10)[0] == 0
    got = [(c.text, c.status) for c in z.commands()]
    assert got == [("false | true", 0), ("setopt pipe_fail", 0), ("false | true", 1), ("unsetopt pipe_fail", 0),
                   ("sleep 1 &", 0), ("wait", 0), ("sleep 2", suspended), ("fg", 0)]


def test_interrupt_exec_and_abrupt_end(make):
    z = make()
    z.start("sleep 30", 1)
    time.sleep(0.3)
    os.write(z.fd, b"\x03")                            # Ctrl+C
    assert z.prompt()[0] == 130
    z.run("echo before exec")
    os.write(z.fd, b"exec zsh -i\r")                   # replaces the shell: no prompt hook for that line
    z.prompt()
    z.run("echo after exec")
    z.start("sleep 30", 2)
    os.kill(z.pid, signal.SIGKILL)                     # abrupt end: no hook runs
    cmds = z.commands()
    got = [(c.text, c.status) for c in cmds]
    assert got == [("sleep 30", 130), ("echo before exec", 0), ("exec zsh -i", None),
                   ("echo after exec", 0), ("sleep 30", None)]
    assert cmds[2].shell.id != cmds[3].shell.id and cmds[2].shell.pid == cmds[3].shell.pid   # a new instance


def test_other_hooks_and_the_prompt_status_are_left_alone(make, tmp_path):
    before = ("autoload -Uz add-zsh-hook\nmine_before() { print -rn -- '[B:'$?']' }\nadd-zsh-hook precmd mine_before\n"
              "mine_pre() { print -rn -- '[E]' }\nadd-zsh-hook preexec mine_pre\nTRAPZERR() { print -rn -- '[ZERR]' }")
    after = "mine_after() { print -rn -- '[A:'$?']' }\nadd-zsh-hook precmd mine_after"
    z = make(before=before, after=after)
    status, out = z.run("false")
    assert status == 1 and "[E]" in out and "[B:1]" in out and "[A:1]" in out and out.count("[ZERR]") == 1
    status, out = z.run("echo X$?X; (exit 3)")
    assert status == 3 and "X1X" in out
    assert [c.status for c in z.commands()] == [1, 3]

    (tmp_path / "plain").mkdir()
    plain = Shell(tmp_path / "plain", before=before, after=after, sources=0)
    try:
        status_plain, out_plain = plain.run("false")
        assert (status_plain, out_plain.count("[ZERR]")) == (1, 1) and "[B:1]" in out_plain   # the same without it
    finally:
        plain.close()


def test_an_unwritable_folder_leaves_the_shell_usable(make, tmp_path):
    locked = tmp_path / "locked"
    locked.mkdir()
    os.chmod(locked, 0o500)
    try:
        z = make(hist=locked / "records", after="mine() { print -rn -- '[A]' }\nadd-zsh-hook precmd mine")
        status, out = z.run("false")
        assert status == 1 and "[A]" in out and "denied" not in out.lower()
        status, out = z.run("echo ok")
        assert status == 0 and "ok" in out and "terminall" not in out.lower()
        assert not (locked / "records").exists()
    finally:
        os.chmod(locked, 0o700)


def test_privacy_pause_disable_and_retention(make):
    z = make()
    z.run("echo one")
    folder = z.hist
    assert os.stat(folder).st_mode & 0o777 == 0o700
    assert all(os.stat(p).st_mode & 0o777 == 0o600 for p in glob.glob(folder + "/*.log"))
    z.run("terminall-history-pause")
    z.run("echo secret-token")
    z.run("terminall-history-resume")
    z.run("echo two")
    assert "secret-token" not in "\n".join(z.raw())
    z.run("_terminall_max_bytes=600")                  # tiny segments: rotation and the last three kept
    for i in range(12):
        z.run(f"echo filler {i} " + "x" * 80)
    files = sorted(os.listdir(folder))
    assert len(files) == 3 and all(f.endswith(".log") for f in files)
    assert all(open(os.path.join(folder, f)).readline().startswith("T1\tH\t") for f in files)
    assert z.run("terminall-history-disable; false")[0] == 1
    _, out = z.run("print -r -- ${#preexec_functions} ${#precmd_functions}")
    assert "0 0" in out
    before = len(z.raw())
    z.run("echo not recorded")
    assert len(z.raw()) == before
    last = h.HistoryReader(folder).read()[-1]
    assert (last.text, last.status) == ("terminall-history-disable; false", 1)   # its own line is finished


def test_normal_exit_leaves_its_line_unfinished(make):
    z = make()
    z.run("echo bye")
    os.write(z.fd, b"exit\r")
    end = time.time() + 10
    while os.waitpid(z.pid, os.WNOHANG) == (0, 0):
        assert time.time() < end, "zsh didn't exit"
        z._read(0.05)
    assert [(c.text, c.status) for c in z.commands()] == [("echo bye", 0), ("exit", None)]


def test_a_new_shell_removes_old_record_files_only(make, tmp_path):
    folder = tmp_path / "records"
    folder.mkdir(mode=0o700)
    old, fresh, other = folder / "1700000000-11-1.1.log", folder / "1790000000-12-1.1.log", folder / "notes.log"
    for p in (old, fresh, other):
        p.write_text("T1\tH\tx\n")
    week_ago = time.time() - 8 * 24 * 3600
    for p in (old, other):
        os.utime(p, (week_ago, week_ago))
    make()
    assert not old.exists() and fresh.exists() and other.exists()


def test_deleting_the_records_while_a_shell_runs(make):
    z = make()
    z.run("echo one")
    reader = h.HistoryReader(z.hist)
    assert [c.text for c in reader.read()] == ["echo one"]
    for p in glob.glob(z.hist + "/*"):
        os.remove(p)
    os.rmdir(z.hist)
    assert reader.read() == []                         # gone at the next read
    z.run("echo two")                                  # the shell starts a new file, with its header
    assert [c.text for c in reader.read()] == ["echo two"]
