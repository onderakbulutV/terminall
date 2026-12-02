"""`--once` / `--json`: a one-off snapshot printed to stdout."""
from __future__ import annotations

import json
import sys
import time

from . import config
from .claude.format_check import warning_text
from .codex.rollout import limits_summary
from .formatting import ago, fmt_dur, fmt_tok, one_line, short_path, today_start
from .store import Store


def print_snapshot(store: Store, as_json: bool, include_closed: bool):
    """Prints the current state once, as text or JSON, and returns."""
    store.refresh()
    if store.format_issues_now:          # a one-off read can't wait for an issue to last
        print(f"terminall: {warning_text(store.format_issues_now, store.claude_version)}", file=sys.stderr)
    ss = store.snapshot(include_closed)
    now = time.time()
    if as_json:
        out = []
        for s in ss:
            c, o, t = s.totals()
            st, act = s.activity()
            out.append(dict(name=s.name, sid=s.sid, agent=s.agent, status=st, doing=act, tty=s.tty, cwd=s.cwd,
                            title=s.title, model=s.model, cost_usd_est=round(c, 4) if s.is_claude else None,
                            output_tokens=o, total_tokens=t, context_tokens=s.context()[0],
                            context_window_est=s.context()[1], last_activity_ago=ago(s.last_ts, now),
                            subagents=len(s.agents)))
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return
    start = store.window_start(now)
    cd, od = store.window_totals(today_start())
    if start:
        c5, o5 = store.window_totals(start)
        end = store.usage_window[1]
        window = (f"5h window ≈{time.strftime('%H:%M', time.localtime(start))}–"
                  f"{time.strftime('%H:%M', time.localtime(end))} (resets in {fmt_dur(end - now)}): "
                  f"{fmt_tok(o5)} out tok ≈${c5:.2f}")
    else:
        window = "5h window: not open"
    print(f"{window}   Today: {fmt_tok(od)} ≈${cd:.2f}")
    limits = limits_summary(store.codex_limits, now)
    if limits:
        print(f"Codex limits: {limits}")
    for s in ss:
        c, o, t = s.totals()
        st, act = s.activity()
        up = ago(s.started, now) if s.live and s.started else "-"
        pct = s.context_percent()
        ctx = f"ctx {pct}%" if pct is not None else "ctx -"
        cost = f"≈${c:8.2f}" if s.is_claude else f"{'-':>10}"
        print(f"[{st:9}] {s.name:22} {s.agent:6} up {up:>8}  {s.tty:8} {s.model:18} {fmt_tok(o):>7} {cost}  {ctx:>8}  "
              f"{ago(s.last_ts, now):>8}  {act}")
    print("\nTerminals (without Claude or Codex):")
    for t in store.terms:
        state = f"▶ {t['cmd']} ({fmt_dur(t['run_sec'])})" if not t["idle"] else "○ idle"
        print(f"  {t['tty']:8} {one_line(t['label'], 22):22} {one_line(short_path(t['cwd']), 34):34} {state}  | {one_line(t['last'], 50)}")
    if not store.terms:
        print("  (no plain terminals open)")
    print("\nLive feed (last 15):")
    for kind, ts, s, obj in store.flow(now - 2 * config.HOUR)[:15]:
        who = s.name if s else obj.get("name", obj.get("owner", "")) if isinstance(obj, dict) else ""
        if kind == "ev":
            what = f"{obj.tool}: {obj.text}" if obj.kind == "tool" else f"prompt: {obj.text}"
            st = "…" if not obj.done else ("✗" if obj.error else "✓")
        elif kind == "commit":
            what, st = f"commit {obj['repo']} {obj['hash'][:7]} {obj['subject']}", ""
        else:
            what, st = obj["text"], ""
        print(f"  {time.strftime('%H:%M:%S', time.localtime(ts))}  {who:18} {st} {one_line(what, 80)}")
    print("\nRecent commits:")
    for c in store.commits[:15]:
        mark = ("✦" if c["claude"] else " ") + ("↑" if c["unpushed"] else " ")
        tag = f"  [{', '.join(c['tags'])}]" if c["tags"] else ""
        print(f"  {ago(c['ts'], now):>8}  {mark} {c['repo']:18} {c['hash'][:7]}  {one_line(c['subject'], 60)}{tag}")
    print("\nRecently edited files:")
    for ts, p, tool, s in store.recent_edits(15):
        print(f"  {ago(ts, now):>8}  {tool:10} {short_path(p, s.cwd):60} [{s.name}]")
