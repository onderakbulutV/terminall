"""Rich renderings of file diffs and file contents (used by the git diff views)."""
from __future__ import annotations

import re

from rich.text import Text


def file_preview(path: str, max_lines: int = 400):
    """Line-numbered contents for files without a diff."""
    t = Text()
    try:
        with open(path, "rb") as fh:
            data = fh.read(400_000)
    except OSError as e:
        t.append(f"(could not read: {e})", style="#6e7681")
        return t
    if b"\0" in data[:4000]:
        t.append("(binary file — contents not shown)", style="#6e7681")
        return t
    lines = data.decode("utf-8", "replace").splitlines()
    for i, ln in enumerate(lines[:max_lines], 1):
        t.append(f"{i:>5} ", style="#484f58"); t.append("│ ", style="#30363d"); t.append(ln + "\n", style="#c9d1d9")
    if len(lines) > max_lines:
        t.append(f"\n… {len(lines) - max_lines} more lines\n", style="italic #e3b341")
    return t

_HUNK_RE = re.compile(r"^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@")

def diff_to_text(raw: str, max_lines: int = 4000):
    """Colored, line-numbered diff."""
    t = Text(no_wrap=False)
    lines = raw.splitlines()
    o = n = 0
    in_hunk = False
    for ln in lines[:max_lines]:
        gut = "            "
        if ln.startswith("diff --git") or ln.startswith("commit "):
            in_hunk = False
            style = "bold #d2a8ff"
        elif not in_hunk and (ln.startswith(("index ", "new file", "deleted file", "similarity", "rename", "old mode",
                                              "new mode", "Binary")) or ln.startswith("    ")):
            style = "#8b949e"
        elif ln.startswith("+++") or ln.startswith("---"):
            style = "bold #8b949e"
        elif ln.startswith("@@"):
            m = _HUNK_RE.match(ln)
            if m:
                o, n = int(m.group(1)), int(m.group(2))
            in_hunk = True
            style = "bold #79c0ff on #0d2340"
        elif in_hunk and ln.startswith("+"):
            gut = f"      {n:>5} "; n += 1
            style = "#aff5b4 on #0f2a18"
        elif in_hunk and ln.startswith("-"):
            gut = f"{o:>5}       "; o += 1
            style = "#ffdcd7 on #3a1418"
        elif in_hunk and ln.startswith("\\"):
            style = "italic #6e7681"
        elif in_hunk:
            gut = f"{o:>5} {n:>5} "; o += 1; n += 1
            style = "#c9d1d9"
        else:
            style = "#c9d1d9"
        t.append(gut, style="#484f58")
        t.append("│ ", style="#30363d")
        t.append(ln + "\n", style=style)
    if len(lines) > max_lines:
        t.append(f"\n… {len(lines) - max_lines} more lines (truncated)\n", style="italic #e3b341")
    if not lines:
        t.append("(no differences)\n", style="#6e7681")
    return t
