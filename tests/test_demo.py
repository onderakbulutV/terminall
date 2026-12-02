import time

from terminall.claude.session import IDLE, INPUT, WORKING
from terminall.demo import DEMO_ROOT, build_demo


def test_demo_shows_made_up_sessions_and_never_acts():
    store, gateway = build_demo()
    store.refresh()
    sessions = store.snapshot(include_closed=False)
    assert [(s.agent, s.activity()[0]) for s in sessions] == [("claude", WORKING), ("codex", WORKING),
                                                              ("claude", INPUT), ("claude", IDLE)]
    assert all(s.cwd.startswith(DEMO_ROOT) for s in sessions)
    assert store.codex_limits["primary"].used_percent == 18.0
    assert [t["label"] for t in store.terms] == ["dev server", "shell"]
    assert len(store.commits) == 5 and store.window_start(time.time())
    # every action is refused: the demo can't reach a real terminal
    for ok, _ in (gateway.type_text("ttys001", "hi"), gateway.interrupt("ttys001"), gateway.close("ttys001"),
                  gateway.open_window("/tmp"), gateway.focus("ttys001"), gateway.notify("t", "m")):
        assert not ok


def test_demo_files_are_removed():
    import os
    from terminall.demo import remove_demo_files
    store, _ = build_demo()
    folder = os.path.dirname(store.sessions_dir)
    assert os.path.isdir(folder)
    remove_demo_files()
    assert not os.path.exists(folder)
