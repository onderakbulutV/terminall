"""Details panel: the selected Claude session or terminal."""
from __future__ import annotations

import time

from rich.text import Text
from textual.containers import VerticalScroll
from textual.widgets import Static

from ... import config
from ...claude.questions import answerable
from ...claude.session import AGENT_LABEL, Session
from ...codex.rollout import limits_summary
from ...formatting import ago, fmt_dur, fmt_tok, one_line, short_path
from ...store import Store, is_terminal_key
from ..theme import STATUS_STYLE, context_style


def claude_details(s: Session, store: Store, now: float) -> Text:
    c, o, tot = s.totals()
    status, doing = s.activity()
    style = STATUS_STYLE.get(status, ("#c9d1d9",))[0] or "#c9d1d9"
    t = Text()
    t.append(f"{s.title or s.name}\n", style=f"bold {s.color}")
    q = store.find_question(s.sid)
    if q:
        how = "q: answer" if answerable(s.agent, q) else "answer it in its window: /focus"
        t.append(f"? {AGENT_LABEL.get(s.agent, s.agent)} is asking: ", style="bold #ffa657")
        t.append(q.prompt or q.title, style="#ffa657")
        t.append(f"  ({len(q.rows)} choices · {how})\n", style="#8b949e")
    t.append("Now: ", style="bold #8b949e")
    t.append(doing + "\n", style=style)
    t.append(f"{s.name}", style="bold")
    t.append(f"  ·  {short_path(s.cwd)}\n", style="#8b949e")
    t.append("Status: ", style="#8b949e")
    t.append(f"{status}", style=STATUS_STYLE.get(status, ("",))[0])
    t.append(f"   Window: {s.tty}   PID: {s.pid or '-'}   Agents: {len(s.agents)}\n", style="#8b949e")
    t.append("Model: ", style="#8b949e")
    t.append(f"{s.model or '-'}\n", style="#a5d6ff")
    used, window = s.context()
    if used:
        pct = s.context_percent()
        t.append("Context: ", style="#8b949e")
        t.append(f"{fmt_tok(used)} / {fmt_tok(window)} ({pct}%)", style=context_style(pct))
        t.append("  · window size is an estimate\n" if s.is_claude else "\n", style="#484f58")
    if not s.is_claude:
        t.append("Total (all history): ", style="#8b949e")
        t.append(f"{fmt_tok(o)} out · {fmt_tok(tot)} tok\n", style="#79c0ff")
        limits = limits_summary(store.codex_limits, now)
        if limits:
            t.append("Codex limits: ", style="#8b949e")
            t.append(limits + "\n", style="#e3b341")
        if s.started:
            t.append(f"Window opened: {time.strftime('%d.%m %H:%M', time.localtime(s.started))} "
                     f"({ago(s.started, now)} ago)\n", style="#8b949e")
        return _prompt_and_reply(t, s, now)
    t.append("Total (all history): ", style="#8b949e")
    t.append(f"{fmt_tok(o)} out · {fmt_tok(tot)} tok", style="#79c0ff")
    t.append(f" · ≈${c:,.2f}\n", style="#e3b341")
    if s.started:
        sc, so, _ = s.totals(s.started)
        t.append("Since this window opened: ", style="#8b949e")
        t.append(f"{fmt_tok(so)} out", style="#79c0ff")
        t.append(f" · ≈${sc:,.2f}\n", style="#e3b341")
    start = store.window_start(now)
    c5, o5, _ = s.totals(start) if start else (0.0, 0, 0)
    t.append("This 5h window: ", style="#8b949e")
    t.append(f"{fmt_tok(o5)} out", style="#79c0ff")
    t.append(f" · ≈${c5:,.2f}\n", style="#e3b341")
    if s.started:
        t.append(f"Window opened: {time.strftime('%d.%m %H:%M', time.localtime(s.started))} "
                 f"({ago(s.started, now)} ago)\n", style="#8b949e")
    return _prompt_and_reply(t, s, now)


def _prompt_and_reply(t: Text, s: Session, now: float) -> Text:
    if s.main and s.main.last_prompt:
        t.append("\nLast prompt\n", style="bold #8b949e")
        t.append(one_line(s.main.last_prompt, 400) + "\n", style="#c9d1d9")
    reply = next((x for x in reversed(s.main.turns) if x[1] == "assistant"), None) if s.main else None
    if reply:
        t.append(f"\nLast reply · {ago(reply[0], now)} ago", style="bold #8b949e")
        t.append("   (y: see all)\n", style="#484f58")
        t.append(one_line(reply[2], 600) + "\n", style="#c9d1d9")
    return t


def terminal_details(t: dict, now: float) -> Text:
    d = Text()
    d.append(f"⌨ {t['label']}\n", style=f"bold {config.TERMINAL_COLOR}")
    d.append("Now: ", style="bold #8b949e")
    if t["idle"]:
        d.append("idle (waiting for a command)\n", style="#8b949e")
    else:
        d.append(f"{t['cmd']}", style="bold #e3b341")
        d.append(f"  · running for {fmt_dur(t['run_sec'])}\n", style="#8b949e")
    if t["screen"]:
        for ln in t["screen"][-14:]:
            d.append("│ ", style="#30363d")
            d.append(ln[:160] + "\n", style="#c9d1d9")
    elif not t["known"]:
        d.append("(screen contents can only be read from Terminal.app windows)\n", style="#6e7681")
    cw = short_path(t["cwd"])
    folder = "…/" + "/".join(cw.split("/")[-3:]) if cw.count("/") > 3 else cw or "-"
    d.append(f"Folder: {folder}\n", style="#8b949e")
    if t.get("last_cmd") and t["idle"]:
        d.append("Last command: ", style="#8b949e")
        d.append(t["last_cmd"] + "\n", style="#c9d1d9")
    d.append(f"Window: {t['tty']}", style="#8b949e")
    if t["window"]:
        d.append(f"  ·  {t['window']}", style="#6e7681")
    last_output = ago(t["changed"], now) + " ago" if t.get("changed") else "-"
    d.append(f"\nUptime: {fmt_dur(t['open_sec'])}   Last output: {last_output}\n", style="#8b949e")
    d.append("\ni: write a command → Enter confirms, Enter on an empty field runs it", style="italic #484f58")
    return d


class DetailsPanel(VerticalScroll):
    DEFAULT_CSS = """
    DetailsPanel { border: round #30363d; border-title-color: #d2a8ff; }
    DetailsPanel > Static { padding: 0 1; }
    """

    _last: Text | None = None   # last rendered text, to skip identical updates

    def compose(self):
        yield Static()

    def on_mount(self):
        self.border_title = "Details"

    def show(self, store: Store, selected: str | None, now: float) -> None:
        term = store.find_terminal(selected)
        if is_terminal_key(selected):
            self.border_title = "Details · terminal"
            text = terminal_details(term, now) if term else Text("Terminal closed", style="#6e7681")
        else:
            s = store.find_session(selected)
            self.border_title = f"Details · {AGENT_LABEL.get(s.agent, s.agent) if s else 'Claude'}"
            text = claude_details(s, store, now) if s else Text("Select a session (↑/↓)", style="#6e7681")
        if text != self._last:
            self._last = text
            self.query_one(Static).update(text)
