"""Recent commits in the repos the open sessions work in."""
from __future__ import annotations

from rich.text import Text
from textual.widgets import DataTable

from ...formatting import ago, one_line


class CommitsTable(DataTable):
    DEFAULT_CSS = """
    CommitsTable { border: round #30363d; border-title-color: #d2a8ff; }
    """

    def __init__(self, **kw):
        super().__init__(cursor_type="none", **kw)
        self._signature = None

    def on_mount(self):
        self.border_title = "Recent commits  ✦ Claude  ↑ not pushed"
        for label, key in [("When", "t"), ("Repo", "r"), ("Message", "m"), ("Commit", "h"), ("Session", "s")]:
            self.add_column(label, key=key)

    def show(self, commits: list[dict], now: float) -> None:
        signature = (tuple(c["hash"] for c in commits), tuple(c["unpushed"] for c in commits), int(now / 30))
        if signature == self._signature:
            return
        self._signature = signature
        self.clear()
        for c in commits:
            fresh = now - c["ts"] < 1800
            commit = Text()
            commit.append("↑" if c["unpushed"] else " ", style="bold #f0883e")
            commit.append(c["hash"][:7], style="#d29922")
            message = Text()
            if c["claude"]:
                message.append("✦ ", style="#d2a8ff")
            message.append(one_line(c["subject"], 52), style="bold #c9d1d9" if fresh else "#c9d1d9")
            for tag in c["tags"]:
                message.append(f"  {tag}", style="bold #3fb950")
            self.add_row(Text(ago(c["ts"], now), style="bold #3fb950" if fresh else "#8b949e"),
                         Text(one_line(c["repo"], 16), style="#79c0ff"),
                         message, commit,
                         Text(one_line(c["owner"] or "-", 16), style="#8b949e"))
        if not commits:
            self.add_row(Text("-", style="#6e7681"), Text("no commits in the last 7 days", style="#6e7681"), "", "", "")
