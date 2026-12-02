"""Top bar: open/working counts and token usage."""
from __future__ import annotations

import time

from rich.text import Text

from ...claude.format_check import warning_text
from ...codex.rollout import limits_summary
from ...formatting import fmt_dur, fmt_tok, today_start
from ...store import Store
from ..widgets import TextView

SEPARATOR = ("   │   ", "#30363d")


def hm(ts: float) -> str:
    return time.strftime("%H:%M", time.localtime(ts))


class StatusBar(TextView):
    DEFAULT_CSS = """
    StatusBar { height: 3; padding: 0 1; background: #161b22; color: #c9d1d9; border-bottom: solid #30363d; }
    """

    def on_mount(self):
        self.set(Text(" Loading… (the first scan can take a few seconds)", style="#8b949e"))

    def show(self, store: Store, now: float) -> None:
        live = [s for s in store.all_sessions() if s.live]
        working = sum(1 for s in live if s.is_busy)
        start = store.window_start(now)
        c5, o5 = store.window_totals(start) if start else (0.0, 0)
        cd, od = store.window_totals(today_start())
        t = Text()
        t.append(" ◆ terminALL  ", style="bold #d2a8ff")
        t.append(f"{len(live)} open", style="bold #c9d1d9")
        t.append(" · ", style="#484f58")
        t.append(f"{working} working", style="bold #3fb950" if working else "#8b949e")
        t.append(*SEPARATOR)
        t.append("5h window ", style="#8b949e")
        if start:
            end = store.usage_window[1]
            t.append(f"≈{hm(start)}–{hm(end)}", style="#c9d1d9")
            t.append(" resets in ", style="#8b949e")
            t.append(fmt_dur(end - now), style="bold #d2a8ff")
            t.append(f"  {fmt_tok(o5)} out", style="bold #79c0ff")
            t.append(f" ≈${c5:,.2f}", style="#e3b341")
        else:
            t.append("not open — the next message starts one", style="#6e7681")
        t.append(*SEPARATOR)
        t.append("Today ", style="#8b949e")
        t.append(f"{fmt_tok(od)} out", style="bold #79c0ff")
        t.append(f" ≈${cd:,.2f}", style="#e3b341")
        limits = limits_summary(store.codex_limits, now, resets=False)
        if limits:
            t.append(*SEPARATOR)
            t.append("Codex ", style="#8b949e")
            t.append(limits, style="#7ee787")
        t.append(*SEPARATOR)
        t.append(time.strftime("%H:%M:%S"), style="#8b949e")
        if store.format_issues:
            t.append(f"\n ⚠ {warning_text(store.format_issues, store.claude_version)}", style="bold #e3b341")
        else:
            t.append("\n $ values are API-equivalent estimates — no extra charge on a Max plan · the 5h window is "
                     "estimated from this Mac's Claude Code transcripts", style="italic #484f58")
        self.set(t)
