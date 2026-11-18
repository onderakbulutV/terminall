import time

from terminall import config
from terminall.claude.session import RAW_BUSY, RAW_IDLE, RAW_WAITING, Session
from terminall.claude.transcript import Transcript
from terminall.notifications import Notifier

from conftest import FakeGateway


def session(status, last_ts=None, name="demo"):
    main = Transcript("/dev/null")
    main.last_ts = time.time() if last_ts is None else last_ts
    return Session(sid="s1", name=name, cwd="/tmp", live=True, status=status, pid=1, tty="ttys001",
                   started=0, status_since=0, main=main, agents=[])


def test_nothing_is_sent_for_the_state_found_at_start():
    n = Notifier(FakeGateway())
    assert n.check([session(RAW_WAITING)], time.time()) == []


def test_question_and_finish_are_announced(monkeypatch):
    monkeypatch.setattr(config, "NOTIFY_MIN_WORK", 20)
    n, now = Notifier(FakeGateway()), time.time()
    n.check([session(RAW_IDLE)], now)
    assert n.check([session(RAW_BUSY)], now) == []                       # starting work is silent
    asked = n.check([session(RAW_WAITING)], now + 5)
    assert [x.title for x in asked] == ["demo needs your answer"]
    n.check([session(RAW_BUSY)], now + 10)
    assert n.check([session(RAW_IDLE)], now + 15) == []                  # a 5 s turn is too short
    n.check([session(RAW_BUSY)], now + 20)
    done = n.check([session(RAW_IDLE)], now + 80)
    assert [x.title for x in done] == ["demo finished"] and "1m 0s" in done[0].message


def test_stuck_is_announced_once_per_working_stretch(monkeypatch):
    monkeypatch.setattr(config, "STUCK_MINUTES", 10)
    n, now = Notifier(FakeGateway()), time.time()
    n.check([session(RAW_IDLE)], now)
    quiet = session(RAW_BUSY, last_ts=now - 700)
    assert [x.title for x in n.check([quiet], now)] == ["demo may be stuck"]
    assert n.check([quiet], now + 1) == []


def test_switches_turn_notifications_off(monkeypatch):
    n, now = Notifier(FakeGateway()), time.time()
    n.check([session(RAW_IDLE)], now)
    monkeypatch.setattr(config, "NOTIFY_INPUT", False)
    assert n.check([session(RAW_WAITING)], now) == []
    monkeypatch.setattr(config, "NOTIFY_INPUT", True)
    monkeypatch.setattr(config, "NOTIFY", False)
    n.check([session(RAW_IDLE)], now)
    assert n.check([session(RAW_WAITING)], now) == []


def test_send_goes_through_the_gateway():
    gw = FakeGateway()
    n, now = Notifier(gw), time.time()
    n.check([session(RAW_IDLE)], now)
    n.send(n.check([session(RAW_WAITING)], now))
    assert gw.notifications == [("terminALL · demo needs your answer", "waiting for your answer")]
