"""Rich renderings of file diffs and file contents (used by the git diff views)."""
from __future__ import annotations

from rich.text import Text

from ..changes import diff_lines, file_lines

DIFF_STYLES = {
    "file": "bold #d2a8ff", "meta": "#8b949e", "path": "bold #8b949e", "hunk": "bold #79c0ff on #0d2340",
    "add": "#aff5b4 on #0f2a18", "del": "#ffdcd7 on #3a1418", "note": "italic #6e7681",
    "ctx": "#c9d1d9", "plain": "#c9d1d9",
}


def file_preview(path: str, max_lines: int = 400):
    """Line-numbered contents for files without a diff."""
    t = Text()
    lines, more, problem = file_lines(path, max_lines)
    if problem:
        t.append(f"({problem})", style="#6e7681")
        return t
    for i, ln in enumerate(lines, 1):
        t.append(f"{i:>5} ", style="#484f58"); t.append("│ ", style="#30363d"); t.append(ln + "\n", style="#c9d1d9")
    if more:
        t.append(f"\n… {more} more lines\n", style="italic #e3b341")
    return t


def diff_to_text(raw: str, max_lines: int = 4000):
    """Colored, line-numbered diff."""
    t = Text(no_wrap=False)
    lines, more = diff_lines(raw, max_lines)
    for kind, old, new, ln in lines:
        gutter = f"{old:>5}" if old is not None else "     "
        gutter += " " + (f"{new:>5}" if new is not None else "     ") + " "
        t.append(gutter, style="#484f58")
        t.append("│ ", style="#30363d")
        t.append(ln + "\n", style=DIFF_STYLES[kind])
    if more:
        t.append(f"\n… {more} more lines (truncated)\n", style="italic #e3b341")
    if not lines:
        t.append("(no differences)\n", style="#6e7681")
    return t
