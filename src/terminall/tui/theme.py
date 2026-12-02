"""Colours, glyphs and labels shared by the panels."""
from __future__ import annotations

from .. import config
from ..claude.session import CLOSED, IDLE, INPUT, WORKING

SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
BARS = "▁▂▃▄▅▆▇█"

# Claude status label -> (style, dot)
STATUS_STYLE = {
    WORKING: ("bold #3fb950", "●"),
    INPUT: ("bold #d29922", "◆"),
    IDLE: ("#8b949e", "○"),
    CLOSED: ("#484f58", "·"),
}



def context_style(percent: int | None) -> str:
    """Context usage: plain, then yellow from CONTEXT_WARN_PERCENT and red from CONTEXT_ALERT_PERCENT."""
    if percent is None:
        return "#30363d"
    if percent >= config.CONTEXT_ALERT_PERCENT:
        return "bold #ff7b72"
    if percent >= config.CONTEXT_WARN_PERCENT:
        return "bold #e3b341"
    return "#8b949e"


# Live feed: tool -> (icon, verb, colour, direction); out = session ━▶ target, in = target ━▶ session
OPS = {
    "Edit": ("✎", "edited", "#7ee787", "out"), "MultiEdit": ("✎", "edited", "#7ee787", "out"),
    "NotebookEdit": ("✎", "edited", "#7ee787", "out"), "Write": ("✚", "wrote", "#7ee787", "out"),
    "Read": ("◉", "read", "#79c0ff", "in"), "Grep": ("⌕", "searched", "#79c0ff", "in"),
    "Glob": ("⌕", "searched", "#79c0ff", "in"), "Bash": ("⌘", "ran", "#e3b341", "out"),
    "Agent": ("⤷", "agent", "#d2a8ff", "out"), "Task": ("⤷", "agent", "#d2a8ff", "out"),
    "WebFetch": ("◍", "web", "#56d4dd", "in"), "WebSearch": ("◍", "web search", "#56d4dd", "in"),
    "SendMessage": ("✉", "message", "#f778ba", "out"), "AskUserQuestion": ("?", "question", "#ffa657", "out"),
    "Skill": ("✦", "skill", "#d2a8ff", "out"), "TodoWrite": ("☑", "plan", "#8b949e", "out"),
}

# Live feed: event kind -> (icon, colour)
EXTRA = {
    "start": ("▶", "#7ee787"), "done": ("✓", "#3fb950"), "open": ("★", "#e3b341"),
    "close": ("■", "#6e7681"), "dash": ("✉", "#f778ba"), "enter": ("↵", "#f778ba"),
    "tstart": ("▶", "#e3b341"), "tdone": ("✓", "#56d4dd"), "topen": ("★", "#56d4dd"), "tclose": ("■", "#6e7681"),
    "tcmd": ("⌘", "#e3b341"), "ctrlc": ("⌃", "#ffa657"), "closewin": ("■", "#ff7b72"),
    "answer": ("?", "#ffa657"),
}
# Feed kinds that terminALL itself caused -> verb shown in the feed
SENT_FROM_TERMINALL = {"dash": "typed", "enter": "run", "tcmd": "run", "ctrlc": "Ctrl+C", "closewin": "closed",
                       "answer": "answered"}

# Recently edited files: tool -> colour
TOOL_COLORS = {"Write": "#7ee787", "Edit": "#e3b341", "MultiEdit": "#e3b341", "NotebookEdit": "#e3b341"}

# Git diff: badge -> (glyph, colour, description)
STATUS_BADGE = {
    "M": ("M", "#e3b341", "modified (uncommitted)"),
    "A": ("A", "#7ee787", "added (staged)"),
    "??": ("+", "#7ee787", "new file (untracked)"),
    "D": ("D", "#ff7b72", "deleted (uncommitted)"),
    "R": ("R", "#79c0ff", "renamed"),
    "✓": ("✓", "#8b949e", "committed — showing the last commit's change"),
    "·": ("·", "#6e7681", "not in a git repo — showing file contents"),
    "⊘": ("⊘", "#6e7681", "not tracked by git (ignored/excluded) — showing file contents"),
}
