"""Timeline timing on 20 sessions with long transcripts: how long a query takes, and how long it holds
the store lock (the window's refresh waits for it). Run from the repository root:

    PYTHONPATH=src .venv/bin/python scripts/timeline_bench.py            # timeline.query (lock only while collecting)
    PYTHONPATH=src .venv/bin/python scripts/timeline_bench.py locked     # timeline.build with the lock held throughout
"""
import os, statistics, sys, tempfile, time
sys.path.insert(0, "tests")
from conftest import FakeGateway, assistant, user
from terminall import timeline
from terminall.store import Store

def fixture(root, sessions=20, turns=150):
    now = time.time()
    for n in range(sessions):
        proj = os.path.join(root, "projects", f"-tmp-project-{n % 6}")
        os.makedirs(proj, exist_ok=True)
        lines, ts = [], now - 3 * 3600
        for t in range(turns):
            ts += 20
            lines.append(user(ts, f"Session {n} turn {t}: please refactor module {t % 17} and run the tests"))
            tid = f"toolu_{n}_{t}"
            lines.append(assistant(ts + 1, f"m{n}-{t}a", [{"type": "tool_use", "id": tid, "name": "Bash",
                                   "input": {"command": f"pytest -q tests/test_{t % 9}.py", "description": "Run tests"}}]))
            err = t % 11 == 0
            lines.append(user(ts + 3, [{"type": "tool_result", "tool_use_id": tid, "is_error": err,
                                        "content": ("FAILED test_x - assert 1 == 2\n" * 20) if err else "ok"}]))
            lines.append(assistant(ts + 5, f"m{n}-{t}b", [{"type": "text", "text": f"Done with turn {t}. " + "details " * 60}], stop="end_turn"))
        with open(os.path.join(proj, f"00000000-0000-4000-8000-{n:012d}.jsonl"), "w") as fh:
            fh.write("\n".join(lines) + "\n")

root = tempfile.mkdtemp(prefix="tl-bench-"); fixture(root)
store = Store(FakeGateway(), claude_dir=root, own_tty="ttys099"); store.refresh()
print("sessions", len(store.all_sessions()))
one = store.all_sessions()[0].sid
def time_it(label, fn, n=15):
    xs = []
    for _ in range(n):
        t = time.perf_counter(); r = fn(); xs.append((time.perf_counter() - t) * 1000)
    print(f"{label:34s} median {statistics.median(xs):6.1f} ms  max {max(xs):6.1f} ms  matched {r['count'] if isinstance(r, dict) and 'count' in r else '?'}")
mode = sys.argv[1] if len(sys.argv) > 1 else "query"
if mode == "locked":
    def run(key, q):
        with store.lock:
            return timeline.build(store, key, q)
else:
    run = lambda key, q: timeline.query(store, key, q)
for label, key, q in (("all sessions, no query", None, ""), ("all sessions, words", None, "module 7 tests"),
                      ("all sessions, is:error", None, "is:error"), ("one session, no query", one, ""),
                      ("one session, words", one, "refactor 3")):
    time_it(label, lambda: run(key, q))
if mode != "locked":
    holds = []
    orig = timeline.collect
    def wrapped(*a, **k):
        t = time.perf_counter(); r = orig(*a, **k); holds.append((time.perf_counter() - t) * 1000); return r
    timeline.collect = wrapped
    for _ in range(10): timeline.query(store, None, "module 7 tests")
    print(f"lock held (all sessions, words)   median {statistics.median(holds):6.1f} ms")
import shutil; shutil.rmtree(root)
