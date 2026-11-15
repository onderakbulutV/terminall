"""Live feed: every session's actions, newest first, as one coloured line each."""
from __future__ import annotations

import os
import time

from rich.text import Text

from ...formatting import fmt_dur, one_line, short_path
from ..theme import EXTRA, OPS, SENT_FROM_TERMINALL, SPIN
from ..widgets import TextView

COMPACT_WIDTH = 76   # narrower panels drop seconds and verbs to leave room for the target


def feed_line(item: tuple, now: float, width: int, selected: str | None, tick: int) -> Text:
    """One feed item -> `[▌]HH:MM:SS who  icon verb ━▶ target    status`."""
    kind, ts, s, obj = item
    age = now - ts
    compact = width < COMPACT_WIDTH
    name_width = 10 if compact else 14
    left = Text(no_wrap=True)
    left.append("▌" if s is not None and s.sid == selected else " ", style=s.color if s else "#30363d")
    left.append(time.strftime("%H:%M " if compact else "%H:%M:%S ", time.localtime(ts)),
                style="#8b949e" if age < 60 else "#484f58")
    suffix = Text(no_wrap=True)

    def who(name: str, color: str, agent: bool = False):
        if agent:
            left.append("⤷", style="#6e7681")
        w = name_width - 1 if agent else name_width
        left.append(one_line(name, w).ljust(w), style=f"bold {color}")
        left.append(" ")

    if kind == "ev":
        e = obj
        if e.kind == "prompt":
            if e.agent:
                who(s.name, s.color, agent=True)
                left.append("⤷ " if compact else "⤷ task ", style="bold #d2a8ff")
                left.append("◀━ ", style="#d2a8ff")
            else:
                who("you", "#c9d1d9")
                left.append("✉ " if compact else "✉ message ", style="bold #f778ba")
                left.append("━▶ ", style="#f778ba")
                left.append(s.name + " ", style=f"bold {s.color}")
            left.append(f"“{e.text}”", style="#c9d1d9")
        else:
            icon, verb, col, direction = OPS.get(e.tool, ("•", e.tool, "#8b949e", "out"))
            who(s.name, s.color, agent=e.agent)
            left.append(f"{icon} " if compact else f"{icon} {verb} ", style=f"bold {col}")
            left.append("━▶ " if direction == "out" else "◀━ ", style=col)
            if e.path:
                left.append(os.path.basename(e.path), style="bold #e6edf3")
                folder = os.path.dirname(e.path)
                if folder.rstrip("/") != (s.cwd or "").rstrip("/") and not compact:
                    left.append(f"  {short_path(folder, s.cwd)}", style="#484f58")
            else:
                left.append(e.text, style="#c9d1d9")
            if e.error:
                suffix.append(" ✗ error", style="bold #ff7b72")
            elif e.done:
                took = e.done - e.ts
                suffix.append(f" ✓ {fmt_dur(took)}" if took >= 1 else " ✓", style="#3fb950")
            elif s.live and age < 3600:
                suffix.append(f" {SPIN[tick % len(SPIN)]} {fmt_dur(age)}", style="bold #e3b341")
    elif kind == "commit":
        c = obj
        who(c["owner"] or c["repo"], s.color if s else "#79c0ff")
        left.append("⎇ " if compact else "⎇ commit ", style="bold #ffa657")
        left.append("━▶ ", style="#ffa657")
        left.append(f"{c['repo']} ", style="bold #79c0ff")
        left.append(f"{c['hash'][:7]} ", style="#d29922")
        left.append(c["subject"], style="#c9d1d9")
        if c["unpushed"]:
            suffix.append(" ↑ not pushed", style="#f0883e")
    else:
        x = obj
        icon, col = EXTRA.get(x["kind"], ("•", "#8b949e"))
        if x["kind"] in SENT_FROM_TERMINALL:
            who("terminALL", "#f778ba")
            left.append(f"{icon} {'typed' if x['kind'] == 'dash' else 'run'} ", style=f"bold {col}")
            left.append("━▶ ", style=col)
            left.append(x["name"] + " ", style=f"bold {x.get('color') or '#c9d1d9'}")
            if x["text"]:
                left.append(f"“{x['text']}”", style="#c9d1d9")
        else:
            who(x["name"], x.get("color") or "#c9d1d9")
            left.append(f"{icon} {x['text']}", style=f"bold {col}")
    left.truncate(max(10, width - suffix.cell_len), overflow="ellipsis", pad=True)
    left.append_text(suffix)
    if age < 2.5:
        left.stylize("on #1b2f23")
    elif age < 6:
        left.stylize("on #141f19")
    return left


def _is_live(item: tuple, now: float) -> bool:
    """Does this line still change on its own (fresh highlight or a running spinner)?"""
    kind, ts, s, obj = item
    running = kind == "ev" and obj.kind == "tool" and not obj.done and s.live and now - ts < 3600
    return now - ts < 6 or running


class LiveFeed(TextView):
    DEFAULT_CSS = """
    LiveFeed { border: round #30363d; border-title-color: #d2a8ff; padding: 0 1; }
    """

    def __init__(self, **kw):
        super().__init__(**kw)
        self.items: list[tuple] = []
        self.show_all = True
        self.animating = False   # True while a visible line has a spinner or highlight

    def on_mount(self):
        self.border_title = "Live feed"

    def set_items(self, items: list[tuple], show_all: bool) -> None:
        self.items, self.show_all = items, show_all

    def paint(self, selected: str | None, tick: int) -> None:
        width, height = self.content_size.width, self.content_size.height
        if width <= 0 or height <= 0:
            return
        now = time.time()
        shown = self.items[:height]
        self.animating = any(_is_live(it, now) for it in shown)
        lines = [feed_line(it, now, width, selected, tick) for it in shown]
        if not lines:
            empty = ("  Nothing in the feed yet — activity appears here as sessions work" if self.show_all else
                     "  No activity on the selected row in the last 3 hours  (f: show all)")
            lines = [Text(empty, style="#484f58")]
        self.set(Text("\n").join(lines))
        recent = sum(1 for it in self.items if now - it[1] < 60)
        self.border_title = f"Live feed · {'all' if self.show_all else 'selected only'}  ⚡ last 1m: {recent}"
        self.border_subtitle = (f"f: {'selected only' if self.show_all else 'all'} · "
                                "✎ edit ◉ read ⌘ cmd ⤷ agent ✉ message ⎇ commit")
