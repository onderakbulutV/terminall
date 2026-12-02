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


# ---------------------------------------------------------------------------- one project, every provider
MAX_FAILURES = 20


def in_project(s: Session, root: str, git_root) -> bool:
    """Does the session work in the repository at `root` (its folder or one below it)?"""
    if not s.cwd:
        return False
    return git_root(s.cwd) == root or s.cwd == root or s.cwd.startswith(root.rstrip("/") + "/")


def touched(s: Session, root: str, start: float, end: float) -> bool:
    """Did the session's tools work in the repository during the period (a session started in a parent
    folder that edits the project, say)?"""
    inside = lambda d: d == root or d.startswith(root.rstrip("/") + "/")
    return any(inside(d) and start <= ts < end for tr in s.transcripts for d, ts in tr.dirs.items())


def busy_in(s: Session, start: float, end: float) -> bool:
    """Any reply, prompt or tool call in the period (Codex sessions record no per-message cost)."""
    return (any(start <= m[0] < end for tr in s.transcripts for m in tr.msgs.values())
            or any(start <= e.ts < end for tr in s.transcripts for e in tr.events))


def dedupe_commits(commits: dict[str, list[dict]]) -> dict[str, list[dict]]:
    """One line per repository and hash, however many times a commit was seen."""
    out = {}
    for root, cs in commits.items():
        seen, keep = set(), []
        for c in sorted(cs, key=lambda c: c["ts"]):
            if c["hash"] not in seen:
                seen.add(c["hash"])
                keep.append(c)
        out[root] = keep
    return out


def render_project_report(project: str, root: str, sessions: list[Session], start: float, end: float,
                          commits: list[dict], pending: list[dict], outside: set[str] = frozenset()) -> str:
    """The day's work on one project by Claude Code and Codex: what was asked, what failed, which files
    changed, the commits (each once), and the task cards still open now."""
    hm = lambda ts: time.strftime("%H:%M", time.localtime(ts))
    label = {"claude": "Claude Code", "codex": "Codex"}
    work = sorted((s for s in sessions if busy_in(s, start, end)),
                  key=lambda s: min([e.ts for tr in s.transcripts for e in tr.events if start <= e.ts < end] or [end]))
    lines = [f"# terminALL report — {project} — {time.strftime('%a %d %b %Y', time.localtime(start))}", "",
             f"`{short_path(root)}`", ""]
    usage = []
    for agent in ("claude", "codex"):
        mine = [s for s in work if s.agent == agent]
        if not mine:
            continue
        cost = sum(s.totals(start, end)[0] for s in mine)
        out = sum(s.totals(start, end)[1] for s in mine)
        money = f" · ≈${cost:,.2f} API-equivalent" if agent == "claude" else " · counts toward your ChatGPT plan"
        usage.append(f"- **{label[agent]}**: {plural(len(mine), 'session')} · {fmt_tok(out)} output tokens{money}")
    if usage:
        lines += ["## Usage", ""] + usage + [""]
    failures, files = [], set()
    for s in work:
        prompts = [e for e in (s.main.events if s.main else []) if e.kind == "prompt" and start <= e.ts < end]
        changed = sorted({p for tr in s.transcripts for ts, p, _ in tr.edits
                          if start <= ts < end and not p.startswith(config.SCRATCH_PREFIXES)})
        files.update(changed)
        failures += [(e.ts, s.name, e) for tr in s.transcripts for e in tr.events
                     if e.error and e.kind == "tool" and start <= e.ts < end]
        where = ", from a folder above it" if s.sid in outside else ""
        lines += [f"## {s.name} ({label.get(s.agent, s.agent)}{where})", ""]
        if prompts:
            lines.append("**Asked**")
            lines += [f"- {hm(e.ts)} {one_line(e.text, 140)}" for e in prompts[:MAX_PROMPTS]]
            if len(prompts) > MAX_PROMPTS:
                lines.append(f"- … and {len(prompts) - MAX_PROMPTS} more")
            lines.append("")
        if changed:
            lines.append(f"**Files changed ({len(changed)})**")
            lines += [f"- `{short_path(p, root)}`" for p in changed[:MAX_FILES]]
            lines.append("")
    if failures:
        failures.sort(key=lambda f: f[0])
        lines += [f"## Failures ({len(failures)})", ""]
        lines += [f"- {hm(ts)} {name} · {e.tool} {one_line(e.text, 100)}" for ts, name, e in failures[:MAX_FAILURES]]
        lines.append("")
    if commits:
        lines += [f"## Commits ({len(commits)})", ""]
        lines += [f"- {hm(c['ts'])} `{c['hash'][:7]}` {one_line(c['subject'], 120)}" for c in commits]
        lines.append("")
    if pending:
        lines += [f"## Task cards still open (now, {time.strftime('%H:%M')} — not part of that day)", ""]
        for p in pending:
            step = f"step {p['step']} · " if p.get("step") else ""
            lines.append(f"- {step}{p['state']} · {one_line(p['goal'], 120)}" + (f" → {p['target']}" if p.get("target") else ""))
        lines.append("")
    if not work and not commits and not pending:
        lines.append(f"No Claude Code or Codex activity in {project} on this day.")
    lines.append("_Claude Code $ values are API-equivalent estimates; Codex usage is shown in tokens._")
    return "\n".join(lines)


def find_project(store: Store, sessions: list[Session], wanted: str) -> tuple[str | None, str]:
    """(repository root, "") for a project name or folder, or (None, why not)."""
    if os.path.isdir(os.path.expanduser(wanted)):
        folder = os.path.abspath(os.path.expanduser(wanted))
        return store.git_root(folder) or folder, ""
    roots = {store.git_root(s.cwd) or s.cwd for s in sessions if s.cwd}
    roots |= set(store.repo_candidates())
    matches = sorted(r for r in roots if r and os.path.basename(r.rstrip("/")).casefold() == wanted.casefold())
    if len(matches) == 1:
        return matches[0], ""
    if matches:
        return None, f"several projects are called {wanted!r}: " + ", ".join(short_path(m) for m in matches) + " — give its folder"
    return None, f"no project called {wanted!r} — give its name as terminALL shows it, or its folder"


def pending_cards(inbox_path: str | None, root: str) -> list[dict]:
    """The task cards for this project that aren't delivered, as the inbox holds them now."""
    from .agent.drafts import DELIVERED
    from .agent.inbox import Inbox
    cards, _ = Inbox(inbox_path).load(read_only=True)
    return [{"step": c.step, "state": c.state, "goal": c.goal, "target": c.target.label if c.target else ""}
            for c in cards if c.root == root and c.state != DELIVERED]


def print_project_report(gateway: TerminalGateway, day: str, project: str, inbox_path: str | None) -> int:
    try:
        start, end = day_bounds(day)
    except ValueError:
        print(f"terminall: --report takes 'today' or a date like 2026-11-18, not {day!r}")
        return 2
    from .codex.sessions import codex_home
    Transcript.trim = False
    store = Store(gateway, recent_hours=(time.time() - start) / config.HOUR + 1, codex_home=codex_home())
    store.refresh()
    sessions = store.all_sessions()
    root, why = find_project(store, sessions, project)
    if not root:
        print(f"terminall: {why}", file=sys.stderr)
        return 2
    mine = [s for s in sessions if in_project(s, root, store.git_root)]
    outside = [s for s in sessions if s not in mine and touched(s, root, start, end)]
    commits = dedupe_commits({root: git.commits_between(root, start, end)})[root]
    name = os.path.basename(root.rstrip("/"))
    print(render_project_report(name, root, mine + outside, start, end, commits, pending_cards(inbox_path, root),
                                {s.sid for s in outside}))
    return 0
