from terminall.system.processes import etime_sec
from terminall.terminals import apply_screen, short_cmd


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
