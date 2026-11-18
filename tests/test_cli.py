import io
import sys

from terminall.cli import set_terminal_title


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
