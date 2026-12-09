"""What the desktop app shows, as plain JSON-ready data: no rich, Textual or webview code here.

Every piece of text is a list of spans, `[text, classes]` or `[text, classes, colour]`. Classes are
tone names (`ok`, `warn`, `muted`, … plus `b` for bold and `i` for italic) that the page's theme maps
to colours, so a theme can be changed without touching this file. The optional colour is a
session's own colour from the settings. The page puts span text in with textContent only: nothing
here is ever treated as markup.

Call the builders with the store lock held, except change(): it runs git and reads the file, so
call it without the lock."""
from __future__ import annotations

import os
import time
import zlib

from . import changes as changes_module, config
from .claude.format_check import warning_text
from .claude.questions import answerable
from .changes import COMMITTED, NO_DIFF, ChangedFile
from .claude.session import AGENT_LABEL, CLOSED, IDLE, INPUT, WORKING, Session, session_counts
from .codex.rollout import limits_summary
from .formatting import ago, fmt_dur, fmt_tok, one_line, short_path, spark_counts, today_start
from .store import Store, is_terminal_key, terminal_key

# Claude status -> (tone, dot). The page spins the dot of a row marked busy.
STATUS = {WORKING: ("ok b", "●"), INPUT: ("amber b", "◆"), IDLE: ("muted", "○"), CLOSED: ("faint", "·")}

# Sessions table: (id, label, align). "doing" takes the width the others leave.
SESSION_COLUMNS = [
    ["dot", "", "left"], ["kind", "Type", "left"], ["name", "Session", "left"], ["tags", "Tags", "left"],
    ["project", "Project", "left"],
    ["status", "Status", "left"], ["up", "Uptime", "right"], ["spark", "Activity 30m", "left"],
    ["c5", "5h win $", "right"], ["cost", "Total ≈$", "right"], ["out", "Out tok", "right"],
    ["ctx", "Ctx", "right"], ["last", "Last act.", "right"], ["doing", "Doing", "left"],
    ["tty", "Window", "left"], ["model", "Model", "left"],
]
FILE_COLUMNS = [["t", "When", "left"], ["op", "Action", "left"], ["f", "File", "left"],
                ["s", "Session", "left"], ["d", "Folder", "left"]]
COMMIT_COLUMNS = [["t", "When", "left"], ["r", "Repo", "left"], ["m", "Message", "left"],
                  ["h", "Commit", "left"], ["s", "Session", "left"]]

# Live feed: tool -> (icon, verb, tone, direction); out = session ━▶ target, in = target ━▶ session
OPS = {
    "Edit": ("✎", "edited", "ok2", "out"), "MultiEdit": ("✎", "edited", "ok2", "out"),
    "NotebookEdit": ("✎", "edited", "ok2", "out"), "Write": ("✚", "wrote", "ok2", "out"),
    "Read": ("◉", "read", "blue", "in"), "Grep": ("⌕", "searched", "blue", "in"),
    "Glob": ("⌕", "searched", "blue", "in"), "Bash": ("⌘", "ran", "warn", "out"),
    "Agent": ("⤷", "agent", "accent", "out"), "Task": ("⤷", "agent", "accent", "out"),
    "WebFetch": ("◍", "web", "cyan", "in"), "WebSearch": ("◍", "web search", "cyan", "in"),
    "SendMessage": ("✉", "message", "pink", "out"), "AskUserQuestion": ("?", "question", "orange", "out"),
    "Skill": ("✦", "skill", "accent", "out"), "TodoWrite": ("☑", "plan", "muted", "out"),
}
# Live feed: event kind -> (icon, tone)
EXTRA = {
    "start": ("▶", "ok2"), "done": ("✓", "ok"), "open": ("★", "warn"), "close": ("■", "dim"),
    "dash": ("✉", "pink"), "enter": ("↵", "pink"), "tstart": ("▶", "warn"), "tdone": ("✓", "cyan"),
    "topen": ("★", "cyan"), "tclose": ("■", "dim"), "tcmd": ("⌘", "warn"), "ctrlc": ("⌃", "orange"),
    "closewin": ("■", "err"), "answer": ("?", "orange"),
}
SENT_FROM_TERMINALL = {"dash": "typed", "enter": "run", "tcmd": "run", "ctrlc": "Ctrl+C", "closewin": "closed",
                       "answer": "answered"}
TOOL_TONES = {"Write": "ok2", "Edit": "warn", "MultiEdit": "warn", "NotebookEdit": "warn"}


def sp(text: str, classes: str = "", color: str | None = None) -> list:
    return [text, classes, color] if color else [text, classes]


def context_tone(percent: int | None) -> str:
    if percent is None:
        return "line"
    if percent >= config.CONTEXT_ALERT_PERCENT:
        return "err b"
    if percent >= config.CONTEXT_WARN_PERCENT:
        return "warn b"
    return "muted"


def sparkline(counts: list[int], color: str) -> dict:
    """Activity per bucket (oldest first), each scaled to 0–1 against the busiest one; the page draws
    them as bars in the row's colour."""
    top = max(counts) or 1
    return {"bars": [round(v / top, 3) for v in counts], "color": color}


def project_color(project: str) -> str:
    return config.SESSION_COLORS[zlib.crc32(project.encode()) % len(config.SESSION_COLORS)]


# ---------------------------------------------------------------------------- header
def header(store: Store, now: float) -> dict:
    live = [s for s in store.all_sessions() if s.live]
    working = sum(1 for s in live if s.is_busy)
    start = store.window_start(now)
    c5, o5 = store.window_totals(start) if start else (0.0, 0)
    cd, od = store.window_totals(today_start())
    if start:
        end = store.usage_window[1]
        window = [sp("5h ", "muted"), sp(f"≈{_hm(start)}–{_hm(end)}", "text"), sp(" · resets ", "muted"),
                  sp(fmt_dur(end - now), "accent b"), sp(f"  {fmt_tok(o5)} out", "blue b"), sp(f" ≈${c5:,.2f}", "warn")]
    else:
        window = [sp("5h window ", "muted"), sp("not open", "dim")]
    return {
        "counts": [sp(f"{len(live)} open", "text b"), sp(" · ", "faint"),
                   sp(f"{working} working", "ok b" if working else "muted")],
        "window": window,
        "today": [sp("Today ", "muted"), sp(f"{fmt_tok(od)} out", "blue b"), sp(f" ≈${cd:,.2f}", "warn")],
        "codex": ([sp("Codex ", "muted"), sp(limits, "ok2")]
                  if (limits := limits_summary(store.codex_limits, now, resets=False)) else []),
        "warning": warning_text(store.format_issues, store.claude_version) if store.format_issues else "",
        "note": ("$ values are API-equivalent estimates — no extra charge on a Max plan. The 5h window is "
                 "estimated from this Mac's Claude Code transcripts; when it isn't open, the next message starts one."),
    }


def _hm(ts: float) -> str:
    return time.strftime("%H:%M", time.localtime(ts))


# ---------------------------------------------------------------------------- sessions table
def ordered_rows(store: Store, include_closed: bool) -> list[tuple[str, str, bool, bool, object]]:
    """(key, project, first in its group, live, session or terminal dict), in table order.

    Open rows are grouped by project (git repo, else folder), groups in name order; inside a group,
    Claude sessions come before terminals. Closed sessions follow."""
    sessions = store.snapshot(include_closed)
    open_rows = [(store.project_of(s.cwd), 0, s.sid, s) for s in sessions if s.live]
    open_rows += [(store.project_of(t["cwd"]), 1, terminal_key(t["tty"]), t) for t in store.terms]
    order = {key: i for i, (_, _, key, _) in enumerate(open_rows)}
    open_rows.sort(key=lambda r: (r[0] == "", r[0].casefold(), r[1], order[r[2]]))
    closed = [(store.project_of(s.cwd), 0, s.sid, s) for s in sessions if not s.live]
    rows, previous = [], None
    for i, (project, _, key, obj) in enumerate(open_rows + closed):
        live = i < len(open_rows)
        rows.append((key, project, (project, live) != previous, live, obj))
        previous = (project, live)
    return rows


def needs_attention(s: Session, now: float) -> bool:
    """An open session waiting for an answer, or working but silent long enough to be stuck."""
    return s.live and (s.activity()[0] == INPUT or s.is_stuck(now))


TAGS_SHOWN = 2          # chips in a row's Tags cell; the rest are counted ("+2"), and listed in Details
TAG_TONES = 8           # tag colours: the page maps tag-0 … tag-7 to its theme's colours


def tag_tone(tag_id: str) -> int:
    """A tag's colour, from its id: it stays the same when the tag is renamed."""
    return zlib.crc32(tag_id.encode()) % TAG_TONES


def sessions(store: Store, include_closed: bool, now: float, attention: bool = False,
             keep: set | frozenset = frozenset(), tags: dict[str, list[list[str]]] | None = None) -> dict:
    """The sessions table. attention: only the rows that need attention, plus the `keep` rows (a send
    waiting for its second Enter stays reachable whatever the filter). tags: owner -> [[tag id, name], …]
    (Tags.chips()); the Tags column is left out (unused) while no row has a tag."""
    start = store.window_start(now)
    tags = tags or {}
    tagged = False
    rows = []
    for key, project, first, live, obj in ordered_rows(store, include_closed):
        if attention and key not in keep and not (isinstance(obj, Session) and needs_attention(obj, now)):
            continue
        if isinstance(obj, Session):
            cells, busy = claude_cells(obj, now, start), obj.is_busy
        else:
            cells, busy = terminal_cells(obj, now), False
        cells["project"] = _project_cell(project, first, live)
        owner = store.tag_owner(key)
        cells["tags"] = tag_cell(tags.get(owner[0], []) if owner else [], live)
        tagged = tagged or bool(cells["tags"])
        rows.append({"key": key, "busy": busy, "live": live, "cells": cells})
    unused = [] if tagged else ["tags"]
    if attention:
        return {"columns": SESSION_COLUMNS, "rows": rows, "unused": unused,
                "title": f"Sessions · needs attention: {attention_count(store, now)}  (n: show all)",
                "empty": "" if rows else "Nothing needs your attention right now — n shows every row"}
    return {"columns": SESSION_COLUMNS, "rows": rows, "unused": unused,
            "title": f"Sessions · {session_counts(store.snapshot(include_closed))}{len(store.terms)} Terminal"
                     + ("  · incl. closed" if include_closed else "")}


def tag_chip(tag_id: str, name: str, live: bool = True, n: int = 24) -> list:
    return sp(one_line(name, n), f"tag tag-{tag_tone(tag_id)}" + ("" if live else " dim"))


def tag_cell(tags: list[list[str]], live: bool = True) -> list:
    """A row's tags ([[id, name], …]) as coloured chips: the first TAGS_SHOWN, then how many more."""
    cell = [tag_chip(tag_id, name, live, 18) for tag_id, name in tags[:TAGS_SHOWN]]
    if len(tags) > TAGS_SHOWN:
        cell.append(sp(f"+{len(tags) - TAGS_SHOWN}", "tag-more"))
    return cell


def tag_roster(store: Store, tags: dict[str, list[list[str]]], include_closed: bool) -> list[dict]:
    """Settings › Tags: every row that can have tags, in the dashboard's order, with the ids of its tags.
    Store lock held."""
    out = []
    for key, project, _first, live, obj in ordered_rows(store, include_closed):
        owner = store.tag_owner(key)
        if not owner:
            continue
        if isinstance(obj, Session):
            kind, name, where = obj.agent, obj.name, obj.tty if live and obj.tty not in ("", "-") else ""
            label = AGENT_LABEL.get(obj.agent, obj.agent)
        else:
            kind, name, where, label = "terminal", obj["label"], obj["tty"], "Terminal"
        out.append({"key": key, "owner": owner[0], "durable": owner[1], "name": name, "kind": kind,
                    "kindLabel": label, "project": project, "where": where, "live": live,
                    "on": [tag_id for tag_id, _ in tags.get(owner[0], [])]})
    return out


def attention_count(store: Store, now: float) -> int:
    return sum(1 for s in store.all_sessions() if needs_attention(s, now))


AGENT_TONE = {"claude": "accent", "codex": "ok2"}


def claude_cells(s: Session, now: float, window_start: float | None) -> dict:
    status, doing = s.activity()
    tone, dot = STATUS.get(status, ("", "?"))
    c, o, _ = s.totals()
    c5 = s.totals(window_start)[0] if window_start else 0.0
    pct = s.context_percent()
    muted = not s.live
    return {
        "dot": [sp(dot, tone)],
        "kind": [sp(AGENT_LABEL.get(s.agent, s.agent), "dim" if muted else AGENT_TONE.get(s.agent, "accent") + " b")],
        "name": [sp(one_line(s.name, 18), "dim")] if muted else [sp(one_line(s.name, 18), "b", s.color)],
        "status": [sp(status, tone)] + ([sp(f" {ago(s.status_since, now)}", "dim")] if s.status_since else []),
        "up": [sp(ago(s.started, now) if s.live and s.started else "-", "text")],
        "spark": sparkline(s.spark(now), s.color),
        "c5": [sp(f"${c5:,.2f}", "warn b")] if c5 else [sp("-", "dim")],
        "cost": [sp(f"${c:,.2f}", "amber")] if s.is_claude else [sp("-", "line")],
        "out": [sp(fmt_tok(o), "blue")],
        "ctx": [sp(f"{pct}%" if pct is not None and s.live else "-", context_tone(pct))],
        "last": [sp(ago(s.last_ts, now), "muted")],
        "doing": [sp(one_line(doing, 300), "orange b" if s.live and s.is_stuck(now) else "dim" if muted else "text")],
        "tty": [sp(s.tty.replace("ttys", "s") if s.tty != "-" else "-", "muted")],
        "model": [sp((s.model or "-").replace("claude-", ""), "model")],
    }


def terminal_cells(t: dict, now: float) -> dict:
    fresh = bool(t.get("changed")) and now - t["changed"] < 4
    if fresh:
        dot = sp("●", "ok2 b")
    else:
        dot = sp("○", "dim") if t["idle"] else sp("▶", "warn b")
    if t["idle"]:
        doing = [sp(f"$ {t['last_cmd']}" if t.get("last_cmd") else "waiting for a command", "dim")]
    else:
        doing = [sp(t["cmd"] or "?", "bright")]
        if t["last"]:
            doing.append(sp(f"  › {t['last']}", "ok2" if fresh else "dim"))
    blank = [sp("-", "line")]
    color = config.TERMINAL_COLOR
    return {
        "dot": [dot],
        "kind": [sp("Terminal", "b", color)],
        "name": [sp(one_line(t["label"], 18), "b", color)],
        "status": ([sp("idle", "muted")] if t["idle"] else
                   [sp("running", "warn b"), sp(f" {fmt_dur(t['run_sec'])}", "dim")]),
        "up": [sp(fmt_dur(t["open_sec"]) if t["open_sec"] else "-", "text")],
        "spark": sparkline(spark_counts(t.get("changes", []), now), color),
        "c5": blank, "cost": blank, "out": blank, "ctx": blank,
        "last": [sp(ago(t["changed"], now) if t.get("changed") else "-", "ok2 b" if fresh else "muted")],
        "doing": doing,
        "tty": [sp(t["tty"].replace("ttys", "s"), "muted")],
        "model": [sp("-", "line")],
    }


def _project_cell(project: str, first: bool, live: bool) -> list:
    """The project name on a group's first row; the rows below it get a quiet continuation mark."""
    if not project:
        return [sp("-", "line")]
    if not first:
        return [sp("〃", "line")]
    return [sp(one_line(project, 16), "b", project_color(project))] if live else [sp(one_line(project, 16), "dim")]


# ---------------------------------------------------------------------------- details
def details(store: Store, selected: str | None, now: float, tags: dict[str, list[list[str]]] | None = None) -> dict:
    """The selected row as lines of spans. taggable: whether the row can have tags (its Manage tags button)."""
    owner = store.tag_owner(selected) if selected else None
    if is_terminal_key(selected):
        t = store.find_terminal(selected)
        lines = terminal_details(t, now) if t else [[sp("Terminal closed", "dim")]]
        title = "Details · terminal"
    else:
        s = store.find_session(selected)
        lines = claude_details(s, store, now) if s else [[sp("Select a session", "dim")]]
        title = f"Details · {AGENT_LABEL.get(s.agent, s.agent) if s else 'Claude'}"
    if owner:
        chips = (tags or {}).get(owner[0], [])
        lines.insert(1, [sp("Tags: ", "muted")] + ([tag_chip(tag_id, name) for tag_id, name in chips] if chips
                                                   else [sp("none yet · give this row a role, such as release or "
                                                            "developer, in Settings › Tags", "dim")]))
    return {"title": title, "lines": lines, "taggable": bool(owner)}


def claude_details(s: Session, store: Store, now: float) -> list[list]:
    c, o, tot = s.totals()
    status, doing = s.activity()
    tone = STATUS.get(status, ("text",))[0] or "text"
    lines = [
        [sp(s.title or s.name, "b", s.color)],
    ]
    q = store.find_question(s.sid)
    if q:
        how = "q: answer" if answerable(s.agent, q) else "answer it in its window: /focus"
        lines.append([sp(f"? {AGENT_LABEL.get(s.agent, s.agent)} is asking: ", "orange b"), sp(q.prompt or q.title, "orange"),
                      sp(f"  ({len(q.rows)} choices · {how})", "muted")])
    lines += [
        [sp("Now: ", "muted b"), sp(doing, tone)],
        [sp(s.name, "b"), sp(f"  ·  {short_path(s.cwd)}", "muted")],
        [sp("Status: ", "muted"), sp(status, tone),
         sp(f"   Window: {s.tty}   PID: {s.pid or '-'}   Agents: {len(s.agents)}", "muted")],
        [sp("Model: ", "muted"), sp(s.model or "-", "model")],
    ]
    used, window = s.context()
    if used:
        pct = s.context_percent()
        lines.append([sp("Context: ", "muted"), sp(f"{fmt_tok(used)} / {fmt_tok(window)} ({pct}%)", context_tone(pct))]
                     + ([sp("  · window size is an estimate", "faint")] if s.is_claude else []))
    if not s.is_claude:
        lines.append([sp("Total (all history): ", "muted"), sp(f"{fmt_tok(o)} out · {fmt_tok(tot)} tok", "blue")])
        limits = limits_summary(store.codex_limits, now)
        if limits:
            lines.append([sp("Codex limits: ", "muted"), sp(limits, "warn")])
        if s.started:
            lines.append([sp(f"Window opened: {time.strftime('%d.%m %H:%M', time.localtime(s.started))} "
                             f"({ago(s.started, now)} ago)", "muted")])
        return lines + _prompt_and_reply(s, now)
    lines.append([sp("Total (all history): ", "muted"), sp(f"{fmt_tok(o)} out · {fmt_tok(tot)} tok", "blue"),
                  sp(f" · ≈${c:,.2f}", "warn")])
    if s.started:
        sc, so, _ = s.totals(s.started)
        lines.append([sp("Since this window opened: ", "muted"), sp(f"{fmt_tok(so)} out", "blue"),
                      sp(f" · ≈${sc:,.2f}", "warn")])
    start = store.window_start(now)
    c5, o5, _ = s.totals(start) if start else (0.0, 0, 0)
    lines.append([sp("This 5h window: ", "muted"), sp(f"{fmt_tok(o5)} out", "blue"), sp(f" · ≈${c5:,.2f}", "warn")])
    if s.started:
        lines.append([sp(f"Window opened: {time.strftime('%d.%m %H:%M', time.localtime(s.started))} "
                         f"({ago(s.started, now)} ago)", "muted")])
    return lines + _prompt_and_reply(s, now)


def _prompt_and_reply(s: Session, now: float) -> list[list]:
    lines = []
    if s.main and s.main.last_prompt:
        lines += [[], [sp("Last prompt", "muted b")], [sp(one_line(s.main.last_prompt, 400), "text")]]
    reply = next((x for x in reversed(s.main.turns) if x[1] == "assistant"), None) if s.main else None
    if reply:
        lines += [[], [sp(f"Last reply · {ago(reply[0], now)} ago", "muted b"), sp("   (y: see all)", "faint")],
                  [sp(one_line(reply[2], 600), "text")]]
    return lines


def terminal_details(t: dict, now: float) -> list[list]:
    color = config.TERMINAL_COLOR
    lines = [[sp(f"⌨ {t['label']}", "b", color)]]
    if t["idle"]:
        lines.append([sp("Now: ", "muted b"), sp("idle (waiting for a command)", "muted")])
    else:
        lines.append([sp("Now: ", "muted b"), sp(t["cmd"], "warn b"), sp(f"  · running for {fmt_dur(t['run_sec'])}", "muted")])
    if t["screen"]:
        lines += [[sp("│ ", "line"), sp(ln[:160], "text mono")] for ln in t["screen"][-14:]]
    elif not t["known"]:
        lines.append([sp("(screen contents can only be read from Terminal.app windows)", "dim")])
    cw = short_path(t["cwd"])
    folder = "…/" + "/".join(cw.split("/")[-3:]) if cw.count("/") > 3 else cw or "-"
    lines.append([sp(f"Folder: {folder}", "muted")])
    if t.get("last_cmd") and t["idle"]:
        lines.append([sp("Last command: ", "muted"), sp(t["last_cmd"], "text")])
    lines.append([sp(f"Window: {t['tty']}", "muted")] + ([sp(f"  ·  {t['window']}", "dim")] if t["window"] else []))
    last_output = ago(t["changed"], now) + " ago" if t.get("changed") else "-"
    lines.append([sp(f"Uptime: {fmt_dur(t['open_sec'])}   Last output: {last_output}", "muted")])
    return lines


# ---------------------------------------------------------------------------- files, commits, feed
def files(store: Store, selected: str | None, show_all: bool, now: float) -> dict:
    if show_all:
        edits = store.recent_edits(60, include_closed=True)
    else:
        edits = [r for r in store.recent_edits(1000, include_closed=True) if r[3].sid == selected][:60]
    rows = []
    for ts, path, tool, s in edits:
        folder = os.path.dirname(path)
        rel = short_path(folder, s.cwd) if folder != s.cwd.rstrip("/") else "."
        parts = rel.split("/")
        if len(parts) > 3:
            rel = "…/" + "/".join(parts[-3:])
        when = [sp("▌ ", "", s.color)] if s.sid == selected else [sp("  ")]
        when.append(sp(ago(ts, now), "ok2 b" if now - ts < 120 else "text"))
        rows.append({"key": f"{ts}:{path}", "cells": {
            "t": when, "op": [sp(tool, f"{TOOL_TONES.get(tool, 'muted')} b")],
            "f": [sp(os.path.basename(path), "b", s.color)], "s": [sp(one_line(s.name, 16), "", s.color)],
            "d": [sp(rel, "muted")]}})
    if not rows:
        if show_all:
            empty = "no files edited in the last 24 hours"
        elif store.find_terminal(selected):
            empty = "the selected row is a terminal — no file records"
        else:
            empty = "this session hasn't edited any files yet"
    else:
        empty = ""
    sel = store.find_session(selected)
    return {"columns": FILE_COLUMNS, "rows": rows, "empty": empty,
            "title": "Recently edited files · all" if show_all else
                     "Recently edited files · only " + (sel.name if sel else "selected")}


def commits(store: Store, now: float) -> dict:
    rows = []
    for c in store.commits:
        fresh = now - c["ts"] < 1800
        message = ([sp("✦ ", "accent")] if c["claude"] else []) + [sp(one_line(c["subject"], 200), "text b" if fresh else "text")]
        message += [sp(f"  {tag}", "ok b") for tag in c["tags"]]
        rows.append({"key": c["hash"], "cells": {
            "t": [sp(ago(c["ts"], now), "ok b" if fresh else "muted")],
            "r": [sp(one_line(c["repo"], 16), "blue")],
            "m": message,
            "h": [sp("↑" if c["unpushed"] else " ", "push b"), sp(c["hash"][:7], "amber mono")],
            "s": [sp(one_line(c["owner"] or "-", 16), "muted")]}})
    return {"columns": COMMIT_COLUMNS, "rows": rows, "empty": "" if rows else "no commits in the last 7 days",
            "title": "Recent commits  ✦ Claude  ↑ not pushed"}


def feed(store: Store, selected: str | None, show_all: bool, now: float, limit: int = 80) -> dict:
    items = store.flow(now - config.FEED_WINDOW, None if show_all else selected)
    lines = [feed_line(it, now, selected) for it in items[:limit]]
    recent = sum(1 for it in items if now - it[1] < 60)
    empty = ("Nothing in the feed yet — activity appears here as sessions work" if show_all else
             "No activity on the selected row in the last 3 hours  (f: show all)")
    return {"lines": lines, "empty": "" if lines else empty,
            "title": f"Live feed · {'all' if show_all else 'selected only'}  ⚡ last 1m: {recent}"}


def feed_line(item: tuple, now: float, selected: str | None) -> dict:
    """One feed item: `{key, mark, time, who, what, status, fresh, running}` (what and status are spans)."""
    kind, ts, s, obj = item
    age = now - ts
    what: list = []
    status: list = []
    running = False

    def who(name: str, color: str | None, agent: bool = False) -> list:
        return ([sp("⤷", "dim")] if agent else []) + [sp(one_line(name, 14), "b", color)]

    if kind == "ev":
        e = obj
        if e.kind == "prompt":
            if e.agent:
                name = who(s.name, s.color, agent=True)
                what = [sp("⤷ task ", "accent b"), sp("◀━ ", "accent")]
            else:
                name = [sp("you", "text b")]
                what = [sp("✉ message ", "pink b"), sp("━▶ ", "pink"), sp(s.name + " ", "b", s.color)]
            what.append(sp(f"“{e.text}”", "text"))
        else:
            icon, verb, tone, direction = OPS.get(e.tool, ("•", e.tool, "muted", "out"))
            name = who(s.name, s.color, agent=e.agent)
            what = [sp(f"{icon} {verb} ", f"{tone} b"), sp("━▶ " if direction == "out" else "◀━ ", tone)]
            if e.path:
                what.append(sp(os.path.basename(e.path), "bright b"))
                folder = os.path.dirname(e.path)
                if folder.rstrip("/") != (s.cwd or "").rstrip("/"):
                    what.append(sp(f"  {short_path(folder, s.cwd)}", "faint"))
            else:
                what.append(sp(e.text, "text"))
            if e.error:
                status = [sp("✗ error", "err b")]
            elif e.done:
                took = e.done - e.ts
                status = [sp(f"✓ {fmt_dur(took)}" if took >= 1 else "✓", "ok")]
            elif s.live and age < 3600:
                running = True
                status = [sp(fmt_dur(age), "warn b")]
    elif kind == "commit":
        c = obj
        name = who(c["owner"] or c["repo"], s.color if s else None)
        what = [sp("⎇ commit ", "orange b"), sp("━▶ ", "orange"), sp(f"{c['repo']} ", "blue b"),
                sp(f"{c['hash'][:7]} ", "amber"), sp(c["subject"], "text")]
        if c["unpushed"]:
            status = [sp("↑ not pushed", "push")]
    else:
        x = obj
        icon, tone = EXTRA.get(x["kind"], ("•", "muted"))
        if x["kind"] in SENT_FROM_TERMINALL:
            name = [sp("terminALL", "pink b")]
            what = [sp(f"{icon} {SENT_FROM_TERMINALL[x['kind']]} ", f"{tone} b"), sp("━▶ ", tone),
                    sp(x["name"] + " ", "b", x.get("color") or None)]
            if x["text"]:
                what.append(sp(f"“{x['text']}”", "text"))
        else:
            name = who(x["name"], x.get("color") or None)
            what = [sp(f"{icon} {x['text']}", f"{tone} b")]
    mine = s is not None and s.sid == selected
    return {"key": f"{kind}:{ts}:{id(obj)}", "mark": s.color if mine else "",
            "time": time.strftime("%H:%M:%S", time.localtime(ts)), "who": name, "what": what, "status": status,
            "fresh": age < 6, "running": running}


# ---------------------------------------------------------------------------- everything
def state(store: Store, selected: str | None, include_closed: bool, files_all: bool, feed_all: bool,
          now: float | None = None, attention: bool = False, keep: set | frozenset = frozenset(),
          tags: dict[str, list[list[str]]] | None = None) -> dict:
    """The whole dashboard. `selected` falls back to the first row when it is gone (or filtered out).
    tags: owner -> [[tag id, name], …] (Tags.chips())."""
    now = time.time() if now is None else now
    table = sessions(store, include_closed, now, attention, keep, tags)
    keys = [r["key"] for r in table["rows"]]
    if selected not in keys:
        selected = keys[0] if keys else None
    return {
        "selected": selected,
        "header": header(store, now),
        "sessions": table,
        "details": details(store, selected, now, tags),
        "files": files(store, selected, files_all, now),
        "feed": feed(store, selected, feed_all, now),
        "commits": commits(store, now),
        "flags": {"includeClosed": include_closed, "filesAll": files_all, "feedAll": feed_all, "attention": attention},
        "attention": attention_count(store, now),
    }


# ---------------------------------------------------------------------------- command palette
def palette(store: Store, now: float | None = None) -> list[dict]:
    """What the command palette can jump to: projects, Claude and Codex sessions (closed ones too) and
    terminals. The page ranks them as you type and adds its own actions."""
    now = time.time() if now is None else now
    items, projects = [], {}
    for key, project, _first, live, obj in ordered_rows(store, include_closed=True):
        if isinstance(obj, Session):
            status = obj.activity()[0]
            where = obj.tty if live and obj.tty not in ("", "-") else ""
            sub = " · ".join(x for x in (project or "no project", status, where, one_line(obj.title, 60)) if x)
            items.append({"kind": obj.agent, "label": obj.name, "sub": sub, "key": key, "live": live,
                          "attention": needs_attention(obj, now)})
            folder = obj.cwd
        else:
            state_ = obj["cmd"] if not obj["idle"] else "idle"
            items.append({"kind": "terminal", "label": obj["label"],
                          "sub": f"{project or 'no project'} · {state_} · {obj['tty']}",
                          "key": key, "live": True, "attention": False})
            folder = obj["cwd"]
        if project:
            p = projects.setdefault(project, {"kind": "project", "label": project, "sub": short_path(folder or ""),
                                              "key": key, "live": live, "attention": False, "rows": 0})
            p["rows"] += 1
            if live and not p["live"]:
                p.update(key=key, live=True)
    for p in projects.values():
        p["sub"] = f"{p['sub']} · {p['rows']} row{'s' if p['rows'] != 1 else ''}"
    return list(projects.values()) + items


# ---------------------------------------------------------------------------- replies view
def replies(store: Store, sid: str | None) -> dict | None:
    """A Claude session's last messages, oldest first. The page renders the text itself (as text,
    never as HTML). None when the row is not a Claude session."""
    s = store.find_session(sid) if sid and not is_terminal_key(sid) else None
    if not s:
        return None
    turns = (s.main.turns if s.main else [])[-config.REPLIES_SHOWN:]
    return {
        "title": f"Replies · {s.name}",
        "agent": AGENT_LABEL.get(s.agent, s.agent),
        "sub": f"last {len(turns)} messages · live",
        "working": s.activity()[0] == WORKING,
        "turns": [{"role": "you" if role == "user" else "claude", "time": _hm(ts), "text": text}
                  for ts, role, text in turns],
    }


# ---------------------------------------------------------------------------- answer view
def question(store: Store, sid: str | None) -> dict | None:
    """The question a Claude or Codex session shows on screen, or None. The page answers it by fingerprint,
    so an answer can't land on a question that replaced it. A row that terminALL can't pick (some Codex
    choices) comes with the reason, and the page doesn't let it be picked."""
    s = store.find_session(sid) if sid and not is_terminal_key(sid) else None
    q = store.find_question(s.sid) if s else None
    if not q:
        return None
    return {
        "title": f"{AGENT_LABEL.get(s.agent, s.agent)} is asking · {s.name}",
        "agent": s.agent,
        "kind": q.kind,
        "context": q.context,
        "rows": [{"title": r.title, "detail": " ".join(r.detail), "text": r.takes_text,
                  "available": not r.unavailable, "note": r.unavailable} for r in q.rows],
        "cursor": q.cursor,
        "fingerprint": q.fingerprint,
    }


# ---------------------------------------------------------------------------- git changes view
# change badge -> (glyph, tone, what it means)
BADGES = {
    "M": ("M", "warn", "modified (uncommitted)"),
    "A": ("A", "ok2", "added (staged)"),
    "??": ("+", "ok2", "new file (untracked)"),
    "D": ("D", "err", "deleted (uncommitted)"),
    "R": ("R", "blue", "renamed"),
    "✓": ("✓", "muted", "committed — showing the last commit's change"),
    "·": ("·", "dim", "not in a git repo — showing file contents"),
    "⊘": ("⊘", "dim", "not tracked by git (ignored/excluded) — showing file contents"),
}


def _badge(f: ChangedFile) -> tuple[str, str, str]:
    return BADGES.get(f.badge, ("?", "muted", ""))


def _counts(f: ChangedFile) -> list[list]:
    if f.adds in (None, "-"):
        return []
    return [sp(f"+{f.adds}", "ok2"), sp(f" −{f.dels}", "err")]


def changes(label: str, files: list[ChangedFile], ids: dict[int, str], all_repos: bool) -> dict:
    """The file list of the git changes view: repos, their folders and files. `ids` maps id(file) to
    the key the page sends back to open that file, so the page never names a path itself."""
    groups = []
    for root, folders in changes_module.grouped(files):
        repo_files = [f for _, fs in folders for f in fs]
        if root:
            dirty = sum(1 for f in repo_files if f.uncommitted)
            head = [sp(f"⎇ {os.path.basename(root)}", "blue b"),
                    sp(f"  {dirty} uncommitted" if dirty else "  clean", "warn" if dirty else "ok")]
            if len(repo_files) - dirty:
                head.append(sp(f" · {len(repo_files) - dirty} committed edits", "dim"))
        else:
            head = [sp("files outside git", "muted b")]
        groups.append({"label": head, "folders": [
            {"name": f"{folder or '.'}/", "files": [_change_row(f, ids[id(f)]) for f in fs]}
            for folder, fs in folders]})
    uncommitted = sum(1 for f in files if f.uncommitted)
    return {
        "title": f"Git changes · {label} · {uncommitted} uncommitted · {len(files)} files",
        "scope": "all" if all_repos else "selected",
        "groups": groups,
        "empty": "" if files else "No changed files in this scope  (t: all repos)",
    }


def _change_row(f: ChangedFile, key: str) -> dict:
    glyph, tone, _ = _badge(f)
    label = [sp(f"{glyph} ", f"{tone} b"), sp(os.path.basename(f.rel), "bright b" if f.kind != COMMITTED else "text")]
    label += [sp("  ", "")] + _counts(f) if _counts(f) else []
    if f.by:
        label.append(sp(f"  ● {f.by}", "dim"))
    return {"id": key, "label": label}


def change(f: ChangedFile, raw_diff: str | None = None) -> dict:
    """One file of the git changes view: a header, then its diff, or its contents when there is no
    diff to show. Lines are [kind, old line number, new line number, text]; `raw_diff` is the file's
    diff when the caller already has it."""
    glyph, tone, desc = _badge(f)
    status = [sp(f"{glyph} {desc}", f"{tone} b")]
    if _counts(f):
        status += [sp("   ", "")] + _counts(f)
    if f.by:
        status.append(sp(f"   ● edited by {f.by}", "muted"))
    head = [[sp(os.path.basename(f.rel), "bright b")], [sp(short_path(f.abs), "dim")], status]
    if f.old:
        head.append([sp(f"old name: {f.old}", "blue")])
    out = {"title": f"{glyph} {f.rel}" + (f"  ·  ⎇ {os.path.basename(f.root)}" if f.root else ""),
           "header": head, "lines": [], "more": 0, "note": ""}
    raw = "" if f.kind == NO_DIFF else (f.diff() if raw_diff is None else raw_diff)
    if raw.strip():
        lines, out["more"] = changes_module.diff_lines(raw)
        out["lines"] = [list(line) for line in lines]
        return out
    if f.kind == COMMITTED:
        out["note"] = "No change to this file found in recent commits — current contents:"
    elif f.kind != NO_DIFF:
        out["note"] = "(no differences)"
        return out
    lines, out["more"], problem = changes_module.file_lines(f.abs)
    if problem:
        out["note"] = (out["note"] + " " if out["note"] else "") + f"({problem})"
    out["lines"] = [["src", None, i, text] for i, text in enumerate(lines, 1)]
    return out
