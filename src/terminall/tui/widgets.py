"""Small reusable widgets and renderables."""
from __future__ import annotations

from rich.text import Text
from textual.widget import Widget

from .theme import BARS


class TextView(Widget):
    """Plain text area that repaints without triggering a layout pass (cheap to update often)."""
    DEFAULT_CSS = "TextView { height: 1fr; }"

    def __init__(self, **kw):
        super().__init__(**kw)
        self._text = Text("")

    def set(self, text: Text) -> None:
        if text != self._text:
            self._text = text
            self.refresh()

    def render(self) -> Text:
        return self._text


def sparkline(counts: list[int], color: str) -> Text:
    """Bar per bucket, scaled to the busiest one; the two newest buckets are bold."""
    mx = max(counts) or 1
    t = Text()
    for i, v in enumerate(counts):
        if v == 0:
            t.append("·", style="#30363d")
        else:
            t.append(BARS[min(len(BARS) - 1, int(v / mx * (len(BARS) - 1)))],
                     style=f"bold {color}" if i >= len(counts) - 2 else color)
    return t
