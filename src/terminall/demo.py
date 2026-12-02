"""--demo: the dashboard filled with made-up sessions, terminals and commits.

For trying terminALL without Claude Code, and for screenshots that show nobody's real work. The data
is written as Claude Code files into a temporary folder, so the normal parsing code reads it. Nothing
on the machine is touched: the demo gateway refuses every action and the demo store never runs ps,
lsof, git or AppleScript."""
from __future__ import annotations

import atexit
import json
import os
import shutil
import signal
import tempfile
import time
from datetime import datetime, timezone

from . import config
from .codex import sessions as codex
from .store import Store
from .system.terminal_app import TerminalGateway

DEMO_ROOT = os.path.join(config.HOME, "terminall-demo")   # shown as ~/terminall-demo/…; never created
REFUSED = (False, "demo mode — nothing is sent to a real terminal")
_FOLDERS: list[str] = []          # temporary folders holding the demo's Claude Code files


class DemoGateway(TerminalGateway):
    """Refuses every action, so the demo can't type into, open or close a real window."""

    def type_text(self, tty, text):
        return REFUSED

    def read_screen(self, tty):
        return ""

    def read_tabs(self, ttys):
        return {}

    def open_window(self, path, mode="terminal", title=""):
        return REFUSED

    def focus(self, tty):
        return REFUSED

    def interrupt(self, tty):
        return REFUSED

    def close(self, tty):
        return REFUSED

    def notify(self, title, message, sound="", tty=None, group=""):
        return False, "the demo doesn't send notifications"

    def tty_commands(self, tty):
        return []

    def claude_in_foreground(self, tty):
        return False

    def agent_in_foreground(self, tty, agent):
        return False


class DemoStore(Store):
    """Reads the demo's Claude Code files like real ones; processes, terminals and commits are made up."""

    def __init__(self, gateway: TerminalGateway, claude_dir: str, pids: dict[int, str], started: float):
        super().__init__(gateway, claude_dir=claude_dir, own_tty=None, codex_home=os.path.join(claude_dir, "codex"))
        self._pids, self._started, self._requests = pids, started, 0

    def _scan_codex(self):
        proc = codex.CodexProcess(CODEX_PID, "ttys006", self._started - 2400, "codex",
                                  os.path.join(DEMO_ROOT, "acme-api"))
        return [proc], {}

    def _process_info(self, pids):
        return {p: (self._pids[p], "claude") for p in pids if p in self._pids}

    def _scan_terminals(self):
        now = time.time()
        self._requests += 1
        n = self._requests
        server = ["  ➜  Local:   http://localhost:5173/",
                  f"  GET /api/health 200 in {4 + n % 7}ms",
                  f"  GET /api/orders?page={n % 9 + 1} 200 in {18 + n % 23}ms"]
        return [
            _terminal("ttys004", "dev server", os.path.join(DEMO_ROOT, "acme-api"), "npm run dev",
                      server, server[-1].strip(), int(now - self._started) + 1260, 4000),
            _terminal("ttys005", "shell", os.path.join(DEMO_ROOT, "docs-site"), "",
                      ["$ git status", "On branch main", "nothing to commit, working tree clean", "$"],
                      "", 0, 2700, last_cmd="git status"),
        ]

    def _question_screens(self, ttys):
        return {tty: DEMO_QUESTION for tty in ttys if tty == "ttys002"}

    def _recent_commits(self, repos):
        now = time.time()
        rows = [(9, "acme-api", "Add rate limiting to the public API.", True, True, "api-refactor"),
                (48, "docs-site", "Rewrite the getting-started guide for the new CLI.", True, False, "docs-site"),
                (95, "mobile-app", "Fix the crash when the order list is empty.", True, False, "mobile-app"),
                (170, "acme-api", "Bump the database driver to 4.2.", False, False, ""),
                (300, "docs-site", "Add a page about webhooks.", False, False, "")]
        return [dict(hash=f"{i + 1:x}{'5e0c9a1b7d3f2e4a' * 3}"[:40], ts=now - m * 60, author="demo", tags=[],
                     subject=s, claude=c, unpushed=u, repo=r, root=os.path.join(DEMO_ROOT, r), owner=o)
                for i, (m, r, s, c, u, o) in enumerate(rows)]


# What the waiting docs-site session's Terminal tab shows: the permission prompt for its last command
DEMO_QUESTION = """⏺ Bash(npx deploy --preview)
  ⎿  Waiting…

────────────────────────────────────────────────────────────────────────────────
 Bash command

   npx deploy --preview
   Deploy a preview of the docs site

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for npx deploy commands in this project
   3. No

 Esc to cancel · Tab to amend
"""


def _terminal(tty, label, cwd, cmd, screen, last, run_sec, open_sec, last_cmd=""):
    return dict(tty=tty, idle=not cmd, cmd=cmd, label=label, title=label, window=label, cwd=cwd, screen=screen,
                known=True, last=last, last_cmd=last_cmd, run_sec=run_sec, open_sec=open_sec, fg_pid=None, shell_pid=1)


# ---------------------------------------------------------------------------- Claude Code files
def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat().replace("+00:00", "Z")


def _line(**d) -> str:
    return json.dumps(d, separators=(",", ":"), ensure_ascii=False)   # Claude Code's compact format


class _Transcript:
    def __init__(self, cwd: str, model: str, title: str):
        self.cwd, self.model, self.lines, self.n = cwd, model, [_line(type="ai-title", aiTitle=title)], 0

    def prompt(self, ts, text):
        self.lines.append(_line(type="user", timestamp=_iso(ts), cwd=self.cwd,
                                message=dict(role="user", content=text)))

    def tool(self, ts, name, inp, context, done=True, error=False, took=4, output=""):
        self.n += 1
        tid = f"toolu_{self.n}"
        self._assistant(ts, [dict(type="tool_use", id=tid, name=name, input=inp)], "tool_use", context)
        if done:
            self.lines.append(_line(type="user", timestamp=_iso(ts + took), cwd=self.cwd, message=dict(
                role="user", content=[dict(type="tool_result", tool_use_id=tid, is_error=error, content=output)])))

    def reply(self, ts, text, context):
        self._assistant(ts, [dict(type="text", text=text)], "end_turn", context)

    def _assistant(self, ts, content, stop, context):
        self.n += 1
        usage = dict(input_tokens=6, cache_read_input_tokens=context - 2000, cache_creation_input_tokens=1994,
                     output_tokens=900 + 260 * self.n)
        self.lines.append(_line(type="assistant", timestamp=_iso(ts), cwd=self.cwd, message=dict(
            id=f"msg_{self.n}", model=self.model, stop_reason=stop, content=content, usage=usage)))


PYTEST_FAILURE = """F...........
=================================== FAILURES ===================================
__________________________ test_limit_resets_per_key ___________________________

    def test_limit_resets_per_key(client):
        for _ in range(100):
            client.get("/orders", headers={"X-Api-Key": "a"})
>       assert client.get("/orders", headers={"X-Api-Key": "b"}).status_code == 200
E       assert 429 == 200

tests/test_rate_limit.py:41: AssertionError
=========================== short test summary info ============================
FAILED tests/test_rate_limit.py::test_limit_resets_per_key - assert 429 == 200
1 failed, 213 passed in 3.84s"""

CSV_FAILURE = """..F
FAILED tests/test_orders.py::test_csv_export_empty - KeyError: 'total'
1 failed, 2 passed in 0.41s"""


def _api_session(now: float, cwd: str) -> _Transcript:
    t = _Transcript(cwd, "claude-opus-5-5", "Rate limiting for the public API")
    f = lambda *p: os.path.join(cwd, *p)
    t.prompt(now - 1500, "Add rate limiting to the public API and cover it with tests")
    t.tool(now - 1480, "Read", dict(file_path=f("src", "app.py")), 42_000)
    t.tool(now - 1460, "Grep", dict(pattern="@router\\.(get|post)"), 46_000)
    t.tool(now - 1400, "Write", dict(file_path=f("src", "middleware", "rate_limit.py")), 58_000)
    t.tool(now - 1330, "Edit", dict(file_path=f("src", "app.py")), 63_000)
    t.tool(now - 1250, "Write", dict(file_path=f("tests", "test_rate_limit.py")), 71_000)
    t.tool(now - 1190, "Bash", dict(command="pytest -q", description="Run the API test suite"), 84_000, error=True, took=38,
           output=PYTEST_FAILURE)
    t.tool(now - 1100, "Edit", dict(file_path=f("src", "middleware", "rate_limit.py")), 92_000)
    t.reply(now - 1040, "Rate limiting is in place: 100 requests per minute per API key, with a `Retry-After` "
                        "header on 429 responses. All 214 tests pass.", 96_000)
    t.prompt(now - 400, "Now make the limit configurable per plan and update the docs")
    t.tool(now - 380, "Read", dict(file_path=f("src", "settings.py")), 101_000)
    t.tool(now - 300, "Edit", dict(file_path=f("src", "settings.py")), 109_000)
    t.tool(now - 210, "Edit", dict(file_path=f("src", "middleware", "rate_limit.py")), 114_000)
    t.tool(now - 120, "Agent", dict(description="Update the API reference for rate limits"), 117_000, took=70)
    t.tool(now - 35, "Bash", dict(command="pytest -q", description="Run the API test suite"), 118_000, done=False)
    return t


def _docs_session(now: float, cwd: str) -> _Transcript:
    t = _Transcript(cwd, "claude-sonnet-5-5", "Getting-started guide for the new CLI")
    f = lambda *p: os.path.join(cwd, *p)
    t.prompt(now - 2400, "Rewrite the getting-started guide for the new CLI")
    t.tool(now - 2380, "Read", dict(file_path=f("docs", "getting-started.md")), 31_000)
    t.tool(now - 2300, "WebFetch", dict(url="https://example.com/cli/changelog"), 39_000)
    t.tool(now - 2200, "Write", dict(file_path=f("docs", "getting-started.md")), 52_000)
    t.reply(now - 2150, "The guide now follows the new `acme init` flow and has a troubleshooting section.", 54_000)
    t.prompt(now - 260, "Build the site and deploy a preview")
    t.tool(now - 240, "Bash", dict(command="npm run build", description="Build the docs site"), 141_000, took=52)
    t.tool(now - 95, "Bash", dict(command="npx deploy --preview", description="Deploy a preview of the docs site"),
           152_000, done=False)
    return t


def _mobile_session(now: float, cwd: str) -> _Transcript:
    t = _Transcript(cwd, "claude-opus-5-5", "Empty order list crash")
    f = lambda *p: os.path.join(cwd, *p)
    t.prompt(now - 6300, "The app crashes when a customer has no orders yet. Find out why and fix it")
    t.tool(now - 6280, "Grep", dict(pattern="orders.first"), 22_000)
    t.tool(now - 6250, "Read", dict(file_path=f("app", "screens", "OrderList.tsx")), 27_000)
    t.tool(now - 6180, "Edit", dict(file_path=f("app", "screens", "OrderList.tsx")), 33_000)
    t.tool(now - 6100, "Write", dict(file_path=f("app", "screens", "__tests__", "OrderList.test.tsx")), 38_000)
    t.tool(now - 6020, "Bash", dict(command="npm test", description="Run the app's unit tests"), 40_000, took=25)
    t.reply(now - 5700, "Fixed: `OrderList` read `orders[0]` before checking the list was empty.\n\n"
                        "**What changed**\n"
                        "- The screen shows the empty state when a customer has no orders\n"
                        "- A new test covers the empty list\n\n"
                        "```tsx\nif (orders.length === 0) return <EmptyOrders />;\n```", 41_000)
    return t


@atexit.register
def remove_demo_files() -> None:
    """Deletes the demo's temporary folders. Runs at exit, and before /restart replaces the process
    (os.execv skips atexit)."""
    while _FOLDERS:
        shutil.rmtree(_FOLDERS.pop(), ignore_errors=True)


# ---------------------------------------------------------------------------- a Codex session
CODEX_PID = 51004
CODEX_THREAD = "00000000-0000-7000-8000-000000000004"


def _write_codex(home: str, now: float, cwd: str) -> None:
    """A Codex thread in the API repo: it wrote a CSV export and is running the tests now."""
    def line(ts, type_, payload):
        return json.dumps({"timestamp": _iso(ts), "type": type_, "payload": payload}, separators=(",", ":"))

    def item(ts, it):
        return line(ts, "event_msg", {"type": "item_completed", "item": it})

    def usage(ts, rid, out, total):
        return line(ts, "token_usage_record", {"response_id": rid, "usage": {"output_tokens": out, "total_tokens": total}})

    f = lambda *p: os.path.join(cwd, *p)
    limits = {"primary": {"used_percent": 18.0, "window_minutes": 300, "resets_at": int(now + 9000)},
              "secondary": {"used_percent": 6.0, "window_minutes": 10080, "resets_at": int(now + 400000)},
              "plan_type": "plus"}
    lines = [
        line(now - 2300, "session_meta", {"id": CODEX_THREAD, "cwd": cwd, "cli_version": "0.173.0",
                                          "history_mode": "paginated", "originator": "codex-tui"}),
        line(now - 2300, "event_msg", {"type": "task_started", "model_context_window": 400000}),
        line(now - 2300, "turn_context", {"cwd": cwd, "model": "gpt-5-codex", "approval_policy": "on-request"}),
        item(now - 2300, {"type": "UserMessage", "content": [{"type": "text", "text": "Add a CSV export to the orders endpoint"}]}),
        item(now - 2290, {"type": "CommandExecution", "command": ["zsh", "-lc", "sed -n 1,80p app/orders.py"],
                          "cwd": cwd, "parsed_cmd": [{"type": "read", "path": "app/orders.py"}], "status": "completed",
                          "exit_code": 0, "duration": {"secs": 0, "nanos": 20_000_000}}),
        item(now - 2200, {"type": "FileChange", "status": "completed", "changes": {
            f("app", "orders.py"): {"type": "update"}, f("app", "export.py"): {"type": "add"}}}),
        item(now - 2172, {"type": "CommandExecution", "command": ["zsh", "-lc", "pytest -q tests/test_orders.py"],
                          "cwd": cwd, "parsed_cmd": [{"type": "unknown", "cmd": "pytest -q tests/test_orders.py"}],
                          "status": "failed", "exit_code": 1, "duration": {"secs": 9, "nanos": 0},
                          "aggregated_output": CSV_FAILURE}),
        item(now - 2150, {"type": "CommandExecution", "command": ["zsh", "-lc", "pytest -q tests/test_orders.py"],
                          "cwd": cwd, "parsed_cmd": [{"type": "unknown", "cmd": "pytest -q tests/test_orders.py"}],
                          "status": "completed", "exit_code": 0, "duration": {"secs": 14, "nanos": 0}}),
        usage(now - 2100, "r1", 2400, 61000),
        item(now - 2100, {"type": "AgentMessage", "content": [{"type": "Text", "text":
                          "`GET /orders?format=csv` now returns a CSV file; the tests cover an empty and a full list."}]}),
        line(now - 2100, "event_msg", {"type": "token_count", "info": {"last_token_usage": {"output_tokens": 2400,
              "total_tokens": 61000}, "model_context_window": 400000}, "rate_limits": limits}),
        line(now - 2100, "event_msg", {"type": "task_complete"}),
        line(now - 60, "event_msg", {"type": "task_started", "model_context_window": 400000}),
        item(now - 60, {"type": "UserMessage", "content": [{"type": "text", "text": "Run the whole test suite"}]}),
        line(now - 50, "response_item", {"type": "custom_tool_call", "call_id": "c2", "name": "exec", "status": "completed",
                                         "input": 'text(await tools.exec_command({cmd:"pytest -q"}));'}),
    ]
    folder = os.path.join(home, "sessions", "2026", "01", "01")
    os.makedirs(folder)
    with open(os.path.join(folder, f"rollout-2026-01-01T00-00-00-{CODEX_THREAD}.jsonl"), "w") as fh:
        fh.write("\n".join(lines) + "\n")
    with open(os.path.join(home, "session_index.jsonl"), "w") as fh:
        fh.write(json.dumps({"id": CODEX_THREAD, "thread_name": "CSV export for orders"}) + "\n")


def remove_files_on_terminate() -> None:
    """A window closed from Terminal (or /close) ends the process with SIGTERM, which skips atexit.
    Call from the main thread."""
    def handler(signum, frame):
        remove_demo_files()
        signal.signal(signum, signal.SIG_DFL)
        os.kill(os.getpid(), signum)
    signal.signal(signal.SIGTERM, handler)


def build_demo() -> tuple[DemoStore, DemoGateway]:
    """Writes the demo's Claude Code files to a temporary folder (removed at exit) and returns a store on it."""
    now = time.time()
    tmp = tempfile.mkdtemp(prefix="terminall-demo-")
    _FOLDERS.append(tmp)
    os.makedirs(os.path.join(tmp, "sessions"))
    sessions = [  # pid, tty, name, folder, raw status, status since, uptime, transcript
        (51001, "ttys001", "api-refactor", "acme-api", "busy", now - 400, 5400, _api_session),
        (51002, "ttys002", "docs-site", "docs-site", "waiting", now - 90, 3000, _docs_session),
        (51003, "ttys003", "mobile-app", "mobile-app", "idle", now - 5700, 9000, _mobile_session),
    ]
    for i, (pid, tty, name, folder, status, since, up, make) in enumerate(sessions):
        sid = f"00000000-0000-4000-8000-00000000000{i + 1}"
        cwd = os.path.join(DEMO_ROOT, folder)
        with open(os.path.join(tmp, "sessions", f"{pid}.json"), "w") as fh:
            json.dump(dict(pid=pid, sessionId=sid, cwd=cwd, name=name, status=status,
                           startedAt=int((now - up) * 1000), statusUpdatedAt=int(since * 1000)), fh)
        proj = os.path.join(tmp, "projects", cwd.replace("/", "-"))
        os.makedirs(proj, exist_ok=True)
        with open(os.path.join(proj, f"{sid}.jsonl"), "w") as fh:
            fh.write("\n".join(make(now, cwd).lines) + "\n")
    _write_codex(os.path.join(tmp, "codex"), now, os.path.join(DEMO_ROOT, "acme-api"))
    pids = {pid: tty for pid, tty, *_ in sessions}
    gateway = DemoGateway()
    store = DemoStore(gateway, tmp, pids, now)
    shell = ("term:ttys005", "⌨ shell")              # what terminALL saw in a plain terminal
    store.add_flow(now - 900, *shell, "tstart", "started: npm run lint", config.TERMINAL_COLOR)
    store.add_flow(now - 870, *shell, "tdone", "finished: npm run lint · 30s", config.TERMINAL_COLOR)
    store.add_flow(now - 840, *shell, "tstart", "started: git status", config.TERMINAL_COLOR)
    store.add_flow(now - 839, *shell, "tdone", "finished: git status · 1s", config.TERMINAL_COLOR)
    return store, gateway
