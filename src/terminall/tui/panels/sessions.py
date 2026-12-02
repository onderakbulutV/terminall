"""Sessions table: Claude sessions and plain terminals in one list."""
from __future__ import annotations

import zlib

from rich.text import Text

from ... import config
from ...claude.session import AGENT_LABEL, WORKING, Session, session_counts
from ...formatting import ago, fmt_dur, fmt_tok, one_line, spark_counts
from ...store import Store, terminal_key
from ..theme import SPIN, STATUS_STYLE, context_style
from ..widgets import FittedTable, sparkline

# (label, key, width) — row dicts below use the same keys in the same order
COLUMNS = [
    ("", "dot", 1), ("Type", "kind", 8), ("Session", "name", 18), ("Project", "project", None), ("Status", "status", 18), ("Uptime", "up", 9),
    ("Activity 30m", "spark", 12), ("5h win $", "c5", None), ("Total ≈$", "cost", None), ("Out tok", "out", None), ("Ctx", "ctx", None),
    ("Last act.", "last", None), ("Doing", "doing", None), ("Window", "tty", None), ("Model", "model", None),
]


AGENT_COLOR = {"claude": "#d2a8ff", "codex": "#7ee787"}


def claude_row(s: Session, now: float, tick: int, window_start: float | None = None) -> dict:
    status, doing = s.activity()
    style, dot = STATUS_STYLE.get(status, ("", "?"))
    if status == WORKING:
        dot = SPIN[tick % len(SPIN)]
    c, o, _ = s.totals()
    c5 = s.totals(window_start)[0] if window_start else 0.0
    pct = s.context_percent()
    return {
        "dot": Text(dot, style=style),
        "kind": Text(AGENT_LABEL.get(s.agent, s.agent), style=f"bold {AGENT_COLOR.get(s.agent, '#d2a8ff')}" if s.live else "#6e7681"),
        "name": Text(one_line(s.name, 18), style=f"bold {s.color}" if s.live else "#6e7681"),
        "project": None,     # filled in by SessionsTable.show, which groups the rows
        "status": Text.assemble((status, style), (f" {ago(s.status_since, now)}" if s.status_since else "", "#6e7681")),
        "up": Text(ago(s.started, now) if s.live and s.started else "-", justify="right", style="#c9d1d9"),
        "spark": sparkline(s.spark(now), s.color),
        "c5": Text(f"${c5:,.2f}" if c5 else "-", justify="right", style="bold #e3b341" if c5 else "#6e7681"),
        "cost": Text(f"${c:,.2f}", justify="right", style="#d29922") if s.is_claude else Text("-", justify="right", style="#30363d"),
        "out": Text(fmt_tok(o), justify="right", style="#79c0ff"),
        "ctx": Text(f"{pct}%" if pct is not None and s.live else "-", justify="right", style=context_style(pct)),
        "last": Text(ago(s.last_ts, now), justify="right", style="#8b949e"),
        "doing": Text(one_line(doing, 300), overflow="ellipsis",
                      style="bold #ffa657" if s.live and s.is_stuck(now) else "#c9d1d9" if s.live else "#6e7681"),
        "tty": Text(s.tty.replace("ttys", "s") if s.tty != "-" else "-", style="#8b949e"),
        "model": Text((s.model or "-").replace("claude-", ""), style="#a5d6ff"),
    }


def terminal_row(t: dict, now: float) -> dict:
    fresh = t.get("changed") and now - t["changed"] < 4
    if t["idle"]:
        dot, dot_style, state = "○", "#6e7681", "idle"
    else:
        dot, dot_style, state = "▶", "bold #e3b341", "running"
    if fresh:
        dot, dot_style = "●", "bold #7ee787"
    if t["idle"]:
        doing = Text(f"$ {t['last_cmd']}" if t.get("last_cmd") else "waiting for a command", style="#6e7681")
    else:
        doing = Text(t["cmd"] or "?", style="#e6edf3")
        if t["last"]:
            doing.append(f"  › {t['last']}", style="#7ee787" if fresh else "#6e7681")
    blank = Text("-", justify="right", style="#30363d")
    return {
        "dot": Text(dot, style=dot_style),
        "kind": Text("Terminal", style=f"bold {config.TERMINAL_COLOR}"),
        "name": Text(one_line(t["label"], 18), style=f"bold {config.TERMINAL_COLOR}"),
        "project": None,
        "status": Text.assemble((state, "bold #e3b341" if not t["idle"] else "#8b949e"),
                                (f" {fmt_dur(t['run_sec'])}" if not t["idle"] else "", "#6e7681")),
        "up": Text(fmt_dur(t["open_sec"]) if t["open_sec"] else "-", justify="right", style="#c9d1d9"),
        "spark": sparkline(spark_counts(t.get("changes", []), now), config.TERMINAL_COLOR),
        "c5": blank, "cost": blank, "out": blank, "ctx": blank,
        "last": Text(ago(t["changed"], now) if t.get("changed") else "-", justify="right",
                     style="bold #7ee787" if fresh else "#8b949e"),
        "doing": doing,
        "tty": Text(t["tty"].replace("ttys", "s"), style="#8b949e"),
        "model": Text("-", style="#30363d"),
    }


def project_cell(project: str, first: bool, live: bool = True) -> Text:
    """The project name on a group's first row; the rows below it get a quiet continuation mark."""
    if not project:
        return Text("-", style="#30363d")
    if not first:
        return Text("  〃", style="#30363d")
    color = config.SESSION_COLORS[zlib.crc32(project.encode()) % len(config.SESSION_COLORS)]
    return Text(one_line(project, 16), style=f"bold {color}" if live else "#6e7681")


class SessionsTable(FittedTable):
    DEFAULT_CSS = """
    SessionsTable { height: auto; max-height: 45%; min-height: 6; border: round #30363d; border-title-color: #d2a8ff; }
    SessionsTable:focus { border: round #8b949e; }
    """
    COLUMNS = COLUMNS
    FLEX_COLUMN = "doing"     # "Doing" takes the width the other columns leave
    FLEX_MIN = 20
    DROP_ORDER = ("model", "up", "spark", "out", "kind", "cost", "last")   # hidden first on narrow screens

    def __init__(self, **kw):
        super().__init__(cursor_type="row", zebra_stripes=False, **kw)
        self.keys: list[str] = []
        self.busy_keys: list[str] = []
        self._cells: dict = {}

    def on_mount(self):
        self.border_title = "Sessions"

    def columns_changed(self) -> None:
        self.force_rebuild()

    def show(self, store: Store, selected: str | None, include_closed: bool, now: float, tick: int) -> str | None:
        """Renders all rows and returns the selected key (the first row when the old one is gone).
        Open rows are grouped by project (git repo, else folder), groups in name order; inside a
        group, Claude sessions (working first) come before terminals. Closed sessions follow."""
        sessions = store.snapshot(include_closed)
        start = store.window_start(now)
        open_rows = [(store.project_of(s.cwd), 0, s.sid, claude_row(s, now, tick, start)) for s in sessions if s.live]
        open_rows += [(store.project_of(t["cwd"]), 1, terminal_key(t["tty"]), terminal_row(t, now)) for t in store.terms]
        order = {key: i for i, (_, _, key, _) in enumerate(open_rows)}
        open_rows.sort(key=lambda r: (r[0] == "", r[0].casefold(), r[1], order[r[2]]))
        closed = [(store.project_of(s.cwd), 0, s.sid, claude_row(s, now, tick, start)) for s in sessions if not s.live]
        rows, previous = [], None
        for i, (project, _, key, row) in enumerate(open_rows + closed):
            live = i < len(open_rows)
            row["project"] = project_cell(project, first=(project, live) != previous, live=live)
            previous = (project, live)
            rows.append((key, row))
        keys = [k for k, _ in rows]
        self.busy_keys = [s.sid for s in sessions if s.is_busy]
        if keys == self.keys:
            for k, r in rows:
                for col in self.shown_columns:
                    val = r[col]
                    if col == "dot" and k in self.busy_keys:
                        continue   # spin() drives the spinner
                    if self._cells.get((k, col)) != val:
                        self._cells[(k, col)] = val
                        self.update_cell(k, col, val, update_width=col != "doing")
        else:
            self.clear()
            self._cells = {}
            for k, r in rows:
                self.add_row(*self.row(r), key=k)
            self.keys = keys
            if selected in keys:
                self.move_cursor(row=keys.index(selected))
            elif keys:
                selected = keys[0]
        self.fit_columns()
        self.border_title = (f"Sessions · {session_counts(sessions)}{len(store.terms)} Terminal"
                             + ("  · incl. closed" if include_closed else ""))
        return selected

    def key_for_tty(self, store: Store, tty: str) -> str | None:
        """Row key of the window on `tty`, once it is listed (as a terminal or a Claude session)."""
        if terminal_key(tty) in self.keys:
            return terminal_key(tty)
        return next((s.sid for s in store.all_sessions() if s.live and s.tty == tty and s.sid in self.keys), None)

    def select_key(self, key: str) -> None:
        if key in self.keys:
            self.move_cursor(row=self.keys.index(key))

    def spin(self, tick: int) -> None:
        dot = Text(SPIN[tick % len(SPIN)], style=STATUS_STYLE[WORKING][0])
        for k in self.busy_keys:
            try:
                self.update_cell(k, "dot", dot)
            except Exception:
                pass

    def force_rebuild(self) -> None:
        self.keys = []
