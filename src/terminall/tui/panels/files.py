"""Recently edited files: all sessions (each in its colour) or only the selected one."""
from __future__ import annotations

import os

from rich.text import Text

from ...formatting import ago, one_line, short_path
from ...store import Store
from ..theme import TOOL_COLORS
from ..widgets import FittedTable


class FilesTable(FittedTable):
    DEFAULT_CSS = """
    FilesTable { border: round #30363d; border-title-color: #d2a8ff; }
    """
    COLUMNS = [("When", "t", None), ("Action", "op", None), ("File", "f", None), ("Session", "s", None),
               ("Folder", "d", None)]
    FLEX_COLUMN = "d"         # the folder column stretches
    DROP_ORDER = ("s", "op")  # the session also shows as the row's colour

    def __init__(self, **kw):
        super().__init__(cursor_type="none", **kw)
        self._signature = None

    def on_mount(self):
        self.border_title = "Recently edited files"

    def columns_changed(self) -> None:
        self._signature = None

    def show(self, store: Store, selected: str | None, show_all: bool, now: float) -> None:
        if show_all:
            rows = store.recent_edits(60, include_closed=True)
        else:
            rows = [r for r in store.recent_edits(1000, include_closed=True) if r[3].sid == selected][:60]
        # rebuild only when the rows change, or to refresh the "When" column (often while edits are fresh)
        newest = rows[0][0] if rows else 0
        signature = (tuple((r[0], r[1], r[2], r[3].sid) for r in rows),
                     int(now / (5 if now - newest < 300 else 30)), selected, show_all)
        if signature == self._signature:
            return
        self._signature = signature
        self.clear()
        for ts, path, tool, s in rows:
            self.add_row(*self.row(dict(zip("t op f s d".split(), self._cells(ts, path, tool, s, selected, now)))))
        if not rows:
            if show_all:
                msg = "no files edited in the last 24 hours"
            elif store.find_terminal(selected):
                msg = "the selected row is a terminal — no file records"
            else:
                msg = "this session hasn't edited any files yet"
            self.add_row(*self.row(dict(t="", op="", f=Text(msg, style="#6e7681"), s="", d="")))
        self.fit_columns()
        sel = store.find_session(selected)
        self.border_title = ("Recently edited files  ·  all" if show_all else
                             "Recently edited files  ·  only " + (sel.name if sel else "selected"))
        self.border_subtitle = f"t: {'selected only' if show_all else 'all'} · d: git diff"

    @staticmethod
    def _cells(ts, path, tool, s, selected, now) -> tuple:
        """Each row in its session's colour; the selected session's rows are marked with ▌."""
        fresh = now - ts < 120
        folder = os.path.dirname(path)
        rel = short_path(folder, s.cwd) if folder != s.cwd.rstrip("/") else "."
        parts = rel.split("/")
        if len(parts) > 3:
            rel = "…/" + "/".join(parts[-3:])
        when = Text("▌ " if s.sid == selected else "  ", style=s.color)
        when.append(ago(ts, now), style="bold #7ee787" if fresh else "#c9d1d9")
        return (when,
                Text(tool, style=f"bold {TOOL_COLORS.get(tool, '#8b949e')}"),
                Text(one_line(os.path.basename(path), 30), style=f"bold {s.color}"),
                Text(one_line(s.name, 16), style=s.color),
                Text(one_line(rel, 120), style="#8b949e", overflow="ellipsis"))
