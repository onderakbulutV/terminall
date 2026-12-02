"""Full-screen view of a Claude session's recent messages (your prompts and Claude's replies)."""
from __future__ import annotations

import time

from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Footer, Markdown

from ...claude.session import AGENT_LABEL, WORKING
from ...config import REPLIES_SHOWN


def replies_markdown(turns: list, status: str, agent: str = "Claude") -> str:
    parts = []
    for ts, role, text in turns:
        hhmm = time.strftime("%H:%M", time.localtime(ts))
        if role == "user":
            parts.append(f"---\n\n### 🧑 You · {hhmm}\n\n> " + text.replace("\n", "\n> "))
        else:
            parts.append(f"### ◆ {agent} · {hhmm}\n\n{text}")
    if status == WORKING:
        parts.append(f"*… {agent} is working — the reply will appear here as it arrives*")
    return "\n\n".join(parts) or "*No replies in this session yet*"


class ReplyScreen(ModalScreen):
    BINDINGS = [Binding("escape", "dismiss", "Close"), Binding("y", "dismiss", "Close"),
                Binding("ctrl+c", "app.quit", "Quit", priority=True)]
    CSS = """
    ReplyScreen { align: center middle; background: #010409 70%; }
    #rbox { width: 92%; height: 92%; border: round #d2a8ff; background: #0d1117; border-title-color: #d2a8ff; }
    #rmd { padding: 0 2; background: #0d1117; }
    """

    def __init__(self, sid: str):
        super().__init__()
        self.sid = sid
        self._signature = None

    def compose(self) -> ComposeResult:
        with VerticalScroll(id="rbox"):
            yield Markdown("", id="rmd")
        yield Footer()

    def on_mount(self):
        self.reload(scroll_end=True)

    def reload(self, scroll_end: bool = False) -> None:
        """Re-renders only when a message was added or grew (called on every app refresh)."""
        store = self.app.store
        with store.lock:
            s = store.find_session(self.sid)
            turns = [list(t) for t in (s.main.turns if s and s.main else [])][-REPLIES_SHOWN:]
            name = s.name if s else "?"
            status = s.activity()[0] if s else ""
            agent = AGENT_LABEL.get(s.agent, s.agent) if s else "Claude"
        signature = (len(turns), turns[-1][0] if turns else 0, len(turns[-1][2]) if turns else 0, status)
        if signature == self._signature:
            return
        self._signature = signature
        box = self.query_one("#rbox")
        at_end = scroll_end or box.scroll_y >= box.max_scroll_y - 2
        self.query_one("#rmd", Markdown).update(replies_markdown(turns, status, agent))
        box.border_title = f"Replies · {name}  (last {len(turns)} messages · live)   Esc/y: close"
        if at_end:  # Markdown lays out asynchronously: scroll to the bottom shortly after
            self.set_timer(0.25, lambda: box.scroll_end(animate=False))
            self.set_timer(0.8, lambda: box.scroll_end(animate=False))
