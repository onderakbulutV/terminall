"""--report: a Markdown summary of one day's work — per session what was asked, what it cost
(API-equivalent) and which files it edited, plus the day's commits in the repos those sessions used."""
from __future__ import annotations

import os
import sys
import time
from datetime import datetime, timedelta

from . import config, git
from .claude.format_check import warning_text
from .claude.session import Session
from .claude.transcript import Transcript
from .formatting import fmt_tok, one_line, short_path
from .store import Store
from .system.terminal_app import TerminalGateway

MAX_PROMPTS = 12
MAX_FILES = 20


def day_bounds(day: str, now: float | None = None) -> tuple[float, float]:
    """Local midnight to midnight for "today" or YYYY-MM-DD. Raises ValueError for anything else."""
    if day == "today":
        d = datetime.fromtimestamp(now or time.time())
    else:
        d = datetime.strptime(day, "%Y-%m-%d")
    start = d.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.timestamp(), (start + timedelta(days=1)).timestamp()


def print_report(gateway: TerminalGateway, day: str) -> int:
    try:
        start, end = day_bounds(day)
    except ValueError:
        print(f"terminall: --report takes 'today' or a date like 2026-11-18, not {day!r}")
        return 2
    if start > time.time():
        print("terminall: that day hasn't started yet")
        return 2
    Transcript.trim = False          # count the whole day, not only what the dashboard keeps
    store = Store(gateway, recent_hours=(time.time() - start) / config.HOUR + 1)
    store.refresh_sessions()
    if store.format_issues_now:          # a one-off read can't wait for an issue to last
        print(f"terminall: {warning_text(store.format_issues_now, store.claude_version)}", file=sys.stderr)
    sessions = store.all_sessions()
    repos = repos_used(store, sessions, start, end)
    commits = {root: git.commits_between(root, start, end) for root in repos}
    print(render_report(sessions, start, end, {r: c for r, c in commits.items() if c}))
    return 0


def repos_used(store: Store, sessions: list[Session], start: float, end: float) -> list[str]:
    """Git repos of the sessions active that day: their folder, and folders their tools touched."""
    roots = set()
    for s in active(sessions, start, end):
        for d in [s.cwd] + [d for tr in s.transcripts for d, ts in tr.dirs.items() if start <= ts < end]:
            r = store.git_root(d) if d else None
            if r:
                roots.add(r)
    return sorted(roots)


def active(sessions: list[Session], start: float, end: float) -> list[Session]:
    """Sessions with replies in the period, earliest first."""
    out = [s for s in sessions if any(start <= m[0] < end for tr in s.transcripts for m in tr.msgs.values())]
    return sorted(out, key=lambda s: first_reply(s, start, end))


def first_reply(s: Session, start: float, end: float) -> float:
    return min(m[0] for tr in s.transcripts for m in tr.msgs.values() if start <= m[0] < end)


def plural(n: int, word: str) -> str:
    return f"{n} {word}" + ("" if n == 1 else "s")


def render_report(sessions: list[Session], start: float, end: float, commits: dict[str, list[dict]]) -> str:
    hm = lambda ts: time.strftime("%H:%M", time.localtime(ts))
    work = active(sessions, start, end)
    lines = [f"# terminALL report — {time.strftime('%a %d %b %Y', time.localtime(start))}", ""]
    if not work and not commits:
        lines.append("No Claude Code activity on this day.")
        return "\n".join(lines)

    total_cost = total_out = n_prompts = 0
    all_files = set()
    sections = []
    for s in work:
        cost, out, _ = s.totals(start, end)
        total_cost += cost
        total_out += out
        prompts = [e for e in (s.main.events if s.main else []) if e.kind == "prompt" and start <= e.ts < end]
        n_prompts += len(prompts)
        files = sorted({p for tr in s.transcripts for ts, p, _ in tr.edits
                        if start <= ts < end and not p.startswith(config.SCRATCH_PREFIXES)})
        all_files.update(files)
        last = max(m[0] for tr in s.transcripts for m in tr.msgs.values() if start <= m[0] < end)
        began = min([first_reply(s, start, end)] + [e.ts for e in prompts])
        sections += [f"## {s.name}", "",
                     f"`{short_path(s.cwd) or '-'}` · {s.model or '-'} · {hm(began)}–{hm(last)}"
                     f" · {fmt_tok(out)} output tokens · ≈${cost:,.2f} · {plural(len(prompts), 'prompt')}", ""]
        if s.title and s.title != s.name:
            sections += [f"_{one_line(s.title, 120)}_", ""]
        if prompts:
            sections.append("**Asked**")
            sections += [f"- {hm(e.ts)} {one_line(e.text, 140)}" for e in prompts[:MAX_PROMPTS]]
            if len(prompts) > MAX_PROMPTS:
                sections.append(f"- … and {len(prompts) - MAX_PROMPTS} more")
            sections.append("")
        if files:
            sections.append(f"**Files edited ({len(files)})**")
            sections += [f"- `{short_path(p, s.cwd)}`" for p in files[:MAX_FILES]]
            if len(files) > MAX_FILES:
                sections.append(f"- … and {len(files) - MAX_FILES} more")
            sections.append("")

    n_commits = sum(len(c) for c in commits.values())
    lines += [f"**{plural(len(work), 'session')}** · {fmt_tok(total_out)} output tokens · ≈${total_cost:,.2f} "
              f"API-equivalent · {plural(n_prompts, 'prompt')} · {plural(len(all_files), 'file')} edited"
              f" · {plural(n_commits, 'commit')}", ""]
    lines += sections
    if commits:
        lines += ["## Commits", ""]
        for root, cs in sorted(commits.items()):
            lines += [f"### {os.path.basename(root)} (`{short_path(root)}`)", ""]
            lines += [f"- {hm(c['ts'])} `{c['hash'][:7]}` {'✦ ' if c['claude'] else ''}{one_line(c['subject'], 120)}"
                      for c in cs]
            lines.append("")
    lines.append("_$ values are API-equivalent estimates; a Max plan has no per-token charge. ✦ = Claude co-authored._")
    return "\n".join(lines)
