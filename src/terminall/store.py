"""Collects everything the dashboard shows and keeps it current.

Each refresh reads only the lines appended to transcripts since the last read. Slower sources
(disk scan, git, terminals) are re-read on their own intervals. `lock` guards all state: the
background refresh holds it while updating and the UI holds it while rendering."""
from __future__ import annotations

import glob
import json
import os
import re
import threading
import time

from . import config, git
from .agent.providers import is_draft_dir
from .claude.format_check import FormatWatch, format_issues
from .claude.questions import Question, parse_for
from .claude.session import RAW_BUSY, RAW_IDLE, RAW_WAITING, STATUS_ORDER, Session, find_transcript
from .claude.transcript import Transcript
from .claude.usage import current_window
from .codex import sessions as codex
from .codex.rollout import CodexTranscript
from .filesystem import scan_mtimes
from .formatting import fmt_dur
from .shell import history_dir
from .shell.history import Command, HistoryReader, live_shells, pid_alive
from .system.processes import process_ages, process_starts, ps_info, tty_process_table, working_dirs
from .system.terminal_app import TerminalGateway
from .terminals import scan_terminals

TERM_PREFIX = "term:"
SHELL_PRUNE_EVERY = 600   # seconds between removals of old zsh record files


def terminal_key(tty: str) -> str:
    """Row key of a plain terminal (Claude sessions use their session id)."""
    return TERM_PREFIX + tty


def is_terminal_key(key: str | None) -> bool:
    return bool(key) and key.startswith(TERM_PREFIX)


# Who a row's tags belong to. A Claude Code session and a Codex thread keep their id when they close and
# open again. A shell, or a Codex window whose thread isn't known for sure, is one process: its pid and the
# second it started ("pid:start") name it while it runs, and a later process on the same tty, or with the
# same pid, gets another name. Without its start time a process can't be told apart after a restart of
# terminALL, so its tags are kept in memory only.
INSTANCE_PREFIXES = ("shell:", "codex-run:")


def instance_owner(prefix: str, pid: int, start: str) -> tuple[str, bool]:
    """(owner, durable) for one process: "shell:ttys004:812:20261209173054", "codex-run:4100:…"."""
    return (f"{prefix}:{pid}:{start}", True) if start else (f"{prefix}:{pid}", False)


def instance_process(owner: str) -> tuple[int, str] | None:
    """(pid, start) of a shell or Codex window owner ("" start: one kept in memory), else None."""
    if not owner.startswith(INSTANCE_PREFIXES):
        return None
    parts = owner.split(":")
    if owner.startswith("shell:"):
        parts = parts[2:]                       # shell:<tty>:<pid>[:<start>]
    else:
        parts = parts[1:]                       # codex-run:<pid>[:<start>]
    if not parts or not parts[0].isdigit() or len(parts) > 2:
        return None
    return int(parts[0]), (parts[1] if len(parts) == 2 else "")


class Store:
    def __init__(self, gateway: TerminalGateway, claude_dir: str = config.CLAUDE_DIR,
                 recent_hours: float = config.DEFAULT_HISTORY_HOURS, own_tty: str | None = None,
                 codex_home: str | None = None):
        """codex_home: Codex's folder (~/.codex) to show its sessions too; None leaves Codex out."""
        self.gateway = gateway
        self.sessions_dir = os.path.join(claude_dir, "sessions")
        self.projects_dir = os.path.join(claude_dir, "projects")
        self.settings_path = os.path.join(claude_dir, "settings.json")
        self.recent_hours = recent_hours
        self.own_tty = own_tty
        self.codex_home = codex_home
        self.lock = threading.RLock()

        self.sessions: list[Session] = []
        self.terms: list[dict] = []
        self.commits: list[dict] = []
        self.disk: dict[str, float] = {}           # file -> mtime (in live session folders)
        self.flow_extra: list[dict] = []           # status changes, sends from terminALL, terminal events
        self.usage_window: tuple[float, float] | None = None   # estimated 5h plan window (start, end)
        self.format_issues: list[str] = []         # signs that Claude Code's file format changed (lasting)
        self.format_issues_now: list[str] = []     # the same, from this refresh alone (for one-off output)
        self._format_watch = FormatWatch(config.FORMAT_GRACE)
        self.claude_version = ""                   # Claude Code version of the open sessions
        self.questions: dict[str, Question] = {}   # session id -> the question on its screen (waiting sessions)
        self.codex_limits: dict = {}               # Codex's latest usage limits ("primary"/"secondary", "plan", "ts")
        # Commands recorded by the zsh integration ([shell_history]), oldest first; the shells among them
        # verified as still open (shell id -> tty); and the project of each command's starting folder
        self.shell_commands: list[Command] = []
        self.shell_live: dict[str, str] = {}
        self.shell_projects: dict[str, str] = {}
        self._shell_reader: HistoryReader | None = None
        self._last_shell_prune = 0.0

        self._transcripts: dict[str, Transcript] = {}
        self._root_cache: dict = {}
        self._recent_paths: list[str] = []
        self._last_glob = self._last_disk = self._last_git = self._last_terms = self._last_questions = 0.0
        self._prev_status: dict = {}
        self._status_init = False
        self._term_prev: dict = {}
        self._terms_init = False
        self._large_context = False   # Claude Code's settings pick a 1M-context model
        self._codex_procs: list[codex.CodexProcess] = []
        self._codex_screens: dict[str, str] = {}   # tty -> visible text of a codex tab
        self._codex_cwd: dict[int, str] = {}
        self._codex_paths: list[str] = []
        self._codex_names: dict[str, str] = {}
        self._codex_attach: dict[str, float] = {}
        self._last_codex_glob = 0.0
        # tags: when each shell and codex process started (pid -> "YYYYmmddHHMMSS"); the Codex windows whose
        # thread was known for sure ((pid, start) -> thread id), kept while a prompt hides the footer; and,
        # from the last refresh, the windows whose tags move to their thread (window owner -> thread owner)
        self._starts: dict[int, str] = {}
        self._codex_verified: dict[tuple[int, str], str] = {}
        self.codex_adoptions: dict[str, str] = {}

    # ------------------------------------------------------------------ refresh
    def refresh(self):
        if time.time() - self._last_terms > config.TERMINAL_RESCAN:
            terms = self._scan_terminals()   # ps/lsof/osascript outside the lock
            procs, screens = self._scan_codex() if self.codex_home else ([], {})
            shell = self._read_shell_history()   # file reads, ps and git outside the lock too
            pids = sorted({t.get("shell_pid") or 0 for t in terms} - {0} | {p.pid for p in procs})
            starts = self._process_starts(pids)
            with self.lock:
                # a ps that failed this time keeps the start already known for a pid still listed, so its
                # tags don't vanish for a scan (a pid that left the list may be used again: it is forgotten)
                self._starts = {p: starts.get(p) or self._starts.get(p) for p in pids
                                if starts.get(p) or self._starts.get(p)}
                self._update_terms(terms, time.time())
                self.shell_commands, self.shell_live, self.shell_projects = shell
                self._codex_procs, self._codex_screens = procs, screens   # before the sessions are built
                self._last_terms = time.time()
        with self.lock:
            self._refresh_sessions()
            repos = self.repo_candidates() if time.time() - self._last_git > config.GIT_RESCAN else None
        if repos is not None:  # git runs outside the lock so the UI never freezes
            commits = self._recent_commits(repos)
            with self.lock:
                self.commits = commits
                self._last_git = time.time()
        if time.time() - self._last_questions > config.QUESTION_RESCAN:
            self._refresh_questions()

    def _refresh_questions(self):
        """Reads the screens of the sessions waiting for an answer, outside the lock."""
        with self.lock:
            waiting = {s.sid: (s.tty, s.agent) for s in self.sessions
                       if s.live and s.status == RAW_WAITING and s.tty not in ("", "-")}
        screens = self._question_screens(sorted({tty for tty, _ in waiting.values()})) if waiting else {}
        found = {sid: parse_for(agent, screens[tty]) for sid, (tty, agent) in waiting.items() if tty in screens}
        with self.lock:
            # a tab that couldn't be read keeps its last question (answering reads the screen again anyway)
            kept = {sid: self.questions[sid] for sid, (tty, _) in waiting.items()
                    if tty not in screens and sid in self.questions}
            self.questions = {**kept, **{sid: q for sid, q in found.items() if q}}
            # a Codex row's status comes from its screen: the fresh read shows an answered prompt gone sooner
            for tty, agent in waiting.values():
                if agent == "codex" and tty in screens:
                    self._codex_screens[tty] = screens[tty]
            self._last_questions = time.time()

    def refresh_sessions(self):
        """Only the Claude sessions and their transcripts (no terminals, git or disk scan)."""
        with self.lock:
            self._last_disk = time.time()    # the disk scan isn't needed here
            self._refresh_sessions()

    # ---- the machine: one method per source, so a demo (or a test) can stand in for it
    def _process_info(self, pids: list[int]) -> dict:
        return ps_info(pids)

    def _process_starts(self, pids: list[int]) -> dict[int, str]:
        return process_starts(pids)

    def _scan_terminals(self) -> list[dict]:
        return scan_terminals(self.gateway, exclude_tty=self.own_tty)

    def _recent_commits(self, repos: dict) -> list[dict]:
        return git.recent_commits(repos)

    def _scan_codex(self) -> tuple[list[codex.CodexProcess], dict[str, str]]:
        """The codex processes in terminals (with their folders) and the text of their tabs."""
        procs = codex.processes(tty_process_table(), time.time())
        new = [p.pid for p in procs if p.pid not in self._codex_cwd]
        if new:
            self._codex_cwd.update(working_dirs(new))
        for p in procs:
            p.cwd = self._codex_cwd.get(p.pid, "")
        self._codex_cwd = {p.pid: p.cwd for p in procs if p.cwd}
        screens = self._question_screens([p.tty for p in procs]) if procs else {}
        return procs, screens

    def shell_history_enabled(self) -> bool:
        return config.SHELL_HISTORY

    def _read_shell_history(self) -> tuple[list[Command], dict[str, str], dict[str, str]]:
        """New zsh command records (incremental), which of their shells are still open, and the project
        of each starting folder. With [shell_history] off, nothing is read."""
        if not self.shell_history_enabled():
            self._shell_reader = None
            return [], {}, {}
        folder = history_dir()
        if self._shell_reader is None or self._shell_reader.folder != folder:
            self._shell_reader = HistoryReader(folder)
        now = time.time()
        commands = self._shell_reader.read(now - self.recent_hours * config.HOUR)
        shells = {c.shell for c in commands}
        live = live_shells(shells, process_ages(sorted({s.pid for s in shells if s.pid})), now)
        if now - self._last_shell_prune > SHELL_PRUNE_EVERY:
            self._shell_reader.prune(lambda shell: shell.id in live or pid_alive(shell), now)
            self._last_shell_prune = now
        projects = {cwd: self.project_of(cwd) for cwd in {c.cwd for c in commands} if cwd}
        return commands, live, projects

    def _question_screens(self, ttys: list[str]) -> dict[str, str]:
        """tty -> the visible text of its Terminal tab."""
        return {tty: tab[2] for tty, tab in self.gateway.read_tabs(ttys).items()}

    def question_screen(self, tty: str) -> str:
        """A fresh read of one tab's visible text (blocking: not with the lock held)."""
        return self._question_screens([tty]).get(tty, "")

    def request_question_rescan(self):
        self._last_questions = 0.0

    def request_history_rescan(self):
        """Look for new transcripts and rollouts on the next refresh (a session's first prompt creates one)."""
        self._last_glob = self._last_codex_glob = 0.0

    def request_terminal_rescan(self):
        """Re-read terminals on the next refresh (after a command ran or a window opened)."""
        self._last_terms = 0.0

    def _refresh_sessions(self):
        now = time.time()
        live = {}
        malformed = 0
        for f in glob.glob(os.path.join(self.sessions_dir, "*.json")):
            try:
                with open(f) as fh:
                    d = json.load(fh)
            except Exception:
                continue            # usually caught mid-write; read again on the next refresh
            if isinstance(d, dict) and d.get("sessionId") and d.get("pid"):
                if not is_draft_dir(d.get("cwd")):       # a General Agent Chat draft, not a session
                    live[d["sessionId"]] = d
            else:
                malformed += 1
        info = self._process_info([int(d["pid"]) for d in live.values()])
        if now - self._last_glob > config.TRANSCRIPT_RESCAN:
            cut = now - self.recent_hours * config.HOUR
            paths = []
            for p in glob.glob(os.path.join(self.projects_dir, "*", "*.jsonl")):
                try:
                    if os.path.getmtime(p) >= cut:
                        paths.append(p)
                except OSError:
                    pass
            self._recent_paths = paths
            self._last_glob = now
            self._large_context = "[1m]" in self._settings_model()

        sessions = []
        seen = set()
        for sid, d in live.items():
            pi = info.get(int(d["pid"]))
            alive = pi is not None and ("claude" in pi[1].lower() or "node" in pi[1].lower())
            path = find_transcript(self.projects_dir, sid)
            # "??": no terminal (claude -p, a background run): shown like a closed tab's "-", so nothing is
            # ever typed into it or read from a screen it doesn't have
            tty = pi[0] if pi and pi[0] not in ("", "??") else "-"
            sessions.append(self._build(sid, path, d, alive, tty))
            seen.add(sid)
        for p in self._recent_paths:
            sid = os.path.basename(p)[:-6]
            if sid not in seen:
                s = self._build(sid, p, None, False, "-")
                if s.main and s.main.msgs:
                    sessions.append(s)
                seen.add(sid)
        claude_sessions = sessions
        if self.codex_home:
            sessions = sessions + self._codex_sessions(now)
        self.sessions = sessions
        self.usage_window = current_window((m[0] for s in claude_sessions for tr in s.transcripts for m in tr.msgs.values()),
                                           now, config.USAGE_WINDOW)
        self._track_status(sessions, now)
        issues = format_issues(list(live.values()), malformed, claude_sessions)
        self.format_issues_now = [text for _, text in issues]
        self.format_issues = self._format_watch.update(issues, now)
        self.claude_version = next((str(d["version"]) for d in live.values() if d.get("version")), "")
        if now - self._last_disk > config.DISK_RESCAN:
            disk = {}
            for root in {s.cwd for s in sessions if s.live and s.cwd}:
                disk.update(scan_mtimes(root, now - self.recent_hours * config.HOUR))
            self.disk = disk
            self._last_disk = now

    def _transcript(self, path: str, agent=False) -> Transcript:
        t = self._transcripts.get(path)
        if t is None:
            t = self._transcripts[path] = Transcript(path)
        t.update(is_agent=agent)
        return t

    def _build(self, sid, path, d, alive, tty) -> Session:
        main = self._transcript(path) if path else None
        agents = []
        if path:
            for ap in glob.glob(os.path.join(path[:-6], "subagents", "*.jsonl")):
                at = self._transcript(ap, agent=True)
                if not at.meta_loaded:
                    at.meta_loaded = True
                    try:
                        with open(ap[:-6] + ".meta.json") as fh:
                            at.desc = (json.load(fh).get("description") or "").strip()
                    except Exception:
                        pass
                agents.append(at)
        d = d or {}
        cwd = d.get("cwd") or (main.cwd if main else "")
        name = d.get("name") or os.path.basename(cwd or "") or sid[:8]
        return Session(
            sid=sid, name=name, cwd=cwd, live=bool(d) and alive,
            status=d.get("status", "") if alive else "",
            pid=d.get("pid"), tty=tty if alive else "-",
            started=(d.get("startedAt") or 0) / 1000, main=main, agents=agents,
            status_since=(d.get("statusUpdatedAt") or 0) / 1000 if alive else 0.0,
            large_context=self._large_context, tag_owner=f"claude:{sid}", tag_durable=True,
        )

    def _codex_sessions(self, now: float) -> list[Session]:
        """A row per codex process in a terminal, plus recent Codex threads no process has open (closed)."""
        home = self.codex_home
        if now - self._last_codex_glob > config.TRANSCRIPT_RESCAN:
            self._codex_paths = codex.rollout_paths(home, now - self.recent_hours * config.HOUR)
            self._codex_names = codex.thread_names(home)
            self._codex_attach = codex.attach_times(home)
            self._last_codex_glob = now
        transcripts: dict[str, CodexTranscript] = {}
        threads = []
        for path in self._codex_paths:
            tid = codex.thread_id(path)
            if not tid:
                continue
            tr = self._transcripts.get(path)
            if not isinstance(tr, CodexTranscript):
                tr = self._transcripts[path] = CodexTranscript(path)
            tr.update()
            tr.title = self._codex_names.get(tid, tr.title)
            transcripts[tid] = tr
            threads.append(codex.Thread(tid, path, tr.cwd, self._codex_attach.get(tid, tr.last_ts), tr.title))
        footers = {p.tty: codex.footer_title(self._codex_screens.get(p.tty, ""), p.cwd) for p in self._codex_procs}
        how: dict[int, str] = {}
        pairs = codex.match(self._codex_procs, threads, footers, how)
        limits = [tr.limits for tr in transcripts.values() if tr.limits]
        self.codex_limits = max(limits, key=lambda x: x["ts"]) if limits else {}

        out = []
        adoptions = {}
        for p in self._codex_procs:
            tr = transcripts.get(pairs.get(p.pid, ""))
            owner, durable = self._codex_owner(p, pairs.get(p.pid, ""), how.get(p.pid, ""), adoptions)
            busy = bool(tr and tr.busy)
            sid = f"codex:{p.pid}"
            screen = self._codex_screens.get(p.tty)
            if screen is None:              # the tab couldn't be read this time: keep what the last read showed
                question = self.questions.get(sid)
            else:
                question = parse_for("codex", screen)
                if question:
                    self.questions[sid] = question
                else:
                    self.questions.pop(sid, None)
            asking = question is not None
            out.append(Session(
                sid=sid, name=self._codex_name(tr, p.cwd), cwd=p.cwd or (tr.cwd if tr else ""),
                live=True, status=RAW_WAITING if asking else RAW_BUSY if busy else RAW_IDLE, pid=p.pid, tty=p.tty,
                started=p.started, status_since=(tr.busy_since if tr and tr.busy_since else p.started),
                main=tr, agents=[], agent="codex", tag_owner=owner, tag_durable=durable))
        self.codex_adoptions = adoptions
        open_ids = set(pairs.values())
        for tid, tr in transcripts.items():
            if tid not in open_ids and tr.msgs:
                out.append(Session(sid=f"codex:{tid}", name=self._codex_name(tr, tr.cwd), cwd=tr.cwd, live=False,
                                   status="", pid=None, tty="-", started=0.0, status_since=0.0, main=tr, agents=[],
                                   agent="codex", tag_owner=f"codex:{tid}", tag_durable=True))
        return out

    def _codex_owner(self, p: codex.CodexProcess, tid: str, how: str, adoptions: dict) -> tuple[str, bool]:
        """Who a Codex window's tags belong to: its thread once that is known for sure (its command line or
        its footer said so), else the window itself. A thread known for sure stays the owner while a prompt
        hides the footer (no thread is matched then); a match to another thread (/new in the same window)
        ends it, and only a sure link makes that thread the owner."""
        start = self._starts.get(p.pid, "")
        window, durable = instance_owner("codex-run", p.pid, start)
        if tid and how in codex.VERIFIED:
            self._codex_verified[(p.pid, start)] = tid
        elif tid and self._codex_verified.get((p.pid, start)) not in (None, tid):
            del self._codex_verified[(p.pid, start)]
        thread = self._codex_verified.get((p.pid, start))
        if not thread:
            return window, durable
        adoptions[window] = f"codex:{thread}"
        return f"codex:{thread}", True

    @staticmethod
    def _codex_name(tr: CodexTranscript | None, cwd: str) -> str:
        """Like Claude Code's session names: the thread title as a short slug, else the folder."""
        slug = "-".join(re.findall(r"[a-z0-9]+", (tr.title if tr else "").lower()))[:32].strip("-")
        return slug or os.path.basename((cwd or "").rstrip("/")) or "codex"

    def _settings_model(self) -> str:
        try:
            with open(self.settings_path) as fh:
                return str(json.load(fh).get("model") or "")
        except Exception:
            return ""

    # ------------------------------------------------------------------ feed events
    def add_flow(self, ts: float, sid: str, name: str, kind: str, text: str = "", color: str = "", shell: int = 0):
        """shell: for a terminal command seen by polling, the pid of the shell that started it (0: unknown)."""
        with self.lock:
            self.flow_extra.append(dict(ts=ts, sid=sid, name=name, kind=kind, text=text, color=color, shell=shell))
            if len(self.flow_extra) > 300:
                self.flow_extra = self.flow_extra[-200:]

    def _track_status(self, sessions, now: float):
        cur = {s.sid: s for s in sessions if s.live}
        if self._status_init:
            for sid, s in cur.items():
                prev = self._prev_status.get(sid)
                if prev is None:
                    self.add_flow(now, sid, s.name, "open", "session opened", s.color)
                elif prev[0] != s.status:
                    at = s.status_since or now
                    if s.status == RAW_BUSY:
                        self.add_flow(at, sid, s.name, "start", "started working", s.color)
                    elif prev[0] == RAW_BUSY:
                        self.add_flow(at, sid, s.name, "done", f"finished · {fmt_dur(at - prev[1])}", s.color)
            for sid, (st, since, name, color) in self._prev_status.items():
                if sid not in cur:
                    self.add_flow(now, sid, name, "close", "closed", color)
        self._prev_status = {sid: (s.status, s.status_since or now, s.name, s.color) for sid, s in cur.items()}
        self._status_init = True

    def _update_terms(self, terms: list[dict], now: float):
        """Adds change history to fresh terminal scans and turns command starts/ends into feed events."""
        seen = set()
        for t in terms:
            tty = t["tty"]
            seen.add(tty)
            prev = self._term_prev.get(tty)
            h = hash(tuple(t["screen"][-12:]))
            t["changed"] = (now if h != prev["hash"] else prev["changed"]) if prev else 0.0
            changes = (prev.get("changes", []) if prev else [])
            if prev and h != prev["hash"]:
                changes = (changes + [now])[-400:]
            t["changes"] = changes
            if not t["idle"] and not t.get("typed") and prev and prev.get("key"):
                t["cmd"] = prev["cmd"]   # the prompt line scrolled off: the command is still running, keep it
            key = t["cmd"] if not t["idle"] else None
            same = bool(prev and prev["key"] == key and key)
            start = prev["start"] if same else now - t["run_sec"]
            parent = (prev.get("parent") if same else t.get("parent")) or 0
            t["run_sec"] = int(now - start) if key else 0
            name = f"⌨ {t['label']}"
            if self._terms_init:
                if prev is None:
                    self.add_flow(now, terminal_key(tty), name, "topen", "terminal opened", config.TERMINAL_COLOR)
                elif prev["key"] != key:
                    if prev["key"]:
                        self.add_flow(now, terminal_key(tty), name, "tdone",
                                      f"finished: {prev['cmd']} · {fmt_dur(now - prev['start'])}", config.TERMINAL_COLOR,
                                      shell=prev.get("parent") or 0)
                    if key:
                        self.add_flow(start, terminal_key(tty), name, "tstart", f"started: {t['cmd']}", config.TERMINAL_COLOR,
                                      shell=parent)
            pid = t.get("shell_pid") or 0
            t["tag_owner"], t["tag_durable"] = (instance_owner(f"shell:{tty}", pid, self._starts.get(pid, ""))
                                                if pid else ("", False))
            self._term_prev[tty] = dict(hash=h, changed=t["changed"], key=key, cmd=t["cmd"],
                                        start=start, label=t["label"], changes=changes, parent=parent)
        for tty in list(self._term_prev):
            if tty not in seen:
                if self._terms_init:
                    self.add_flow(now, terminal_key(tty), f"⌨ {self._term_prev[tty]['label']}", "tclose",
                                  "terminal closed", config.TERMINAL_COLOR)
                self._term_prev.pop(tty)
        self.terms = terms
        self._terms_init = True

    def flow(self, since: float, sid: str | None = None, limit: int = 120) -> list[tuple]:
        """Feed items, newest first: (kind, ts, session|None, object)."""
        items = []
        names = {}
        for s in self.sessions:
            names[s.name] = s
            if sid and s.sid != sid:
                continue
            for tr in s.transcripts:
                for e in tr.events:
                    if e.ts >= since:
                        items.append(("ev", e.ts, s, e))
        for x in self.flow_extra:
            if x["ts"] >= since and (not sid or x["sid"] == sid):
                items.append(("x", x["ts"], None, x))
        sel = self.find_session(sid) if sid else None
        for c in self.commits:
            if c["ts"] >= since and (not sid or (sel and c["owner"] == sel.name)):
                items.append(("commit", c["ts"], names.get(c["owner"]), c))
        items.sort(key=lambda x: -x[1])
        return items[:limit]

    # ------------------------------------------------------------------ queries
    def all_sessions(self) -> list[Session]:
        with self.lock:
            return list(self.sessions)

    def snapshot(self, include_closed: bool) -> list[Session]:
        """Sessions sorted by status (working first), then by latest activity."""
        ss = self.all_sessions()
        if not include_closed:
            ss = [s for s in ss if s.live]
        ss.sort(key=lambda s: (STATUS_ORDER.get(s.activity()[0], 9), -s.last_ts))
        return ss

    def find_session(self, sid: str | None) -> Session | None:
        return next((s for s in self.sessions if s.sid == sid), None) if sid else None

    def find_question(self, sid: str | None) -> Question | None:
        s = self.find_session(sid)
        return self.questions.get(sid) if s and s.live and s.status == RAW_WAITING else None

    def tag_owner(self, key: str | None) -> tuple[str, bool] | None:
        """(owner, durable) of a row's tags (see instance_owner), or None for a row that can't have tags."""
        t = self.find_terminal(key)
        if t is not None:
            return (t["tag_owner"], t["tag_durable"]) if t.get("tag_owner") else None
        s = self.find_session(key)
        return (s.tag_owner, s.tag_durable) if s and s.tag_owner else None

    def running_instances(self, owners: list[str]) -> set[str] | None:
        """Which shell and Codex window owners still name a running process (blocking: runs ps, so not with
        the lock held). None when ps couldn't tell: then nothing may be taken for gone."""
        procs = {o: instance_process(o) for o in owners}
        procs = {o: p for o, p in procs.items() if p}
        me = os.getpid()
        starts = self._process_starts(sorted({pid for pid, _ in procs.values()} | {me}))
        if me not in starts:
            return None
        return {o for o, (pid, start) in procs.items() if pid in starts and (not start or starts[pid] == start)}

    def find_terminal(self, key: str | None) -> dict | None:
        if not is_terminal_key(key):
            return None
        return next((t for t in self.terms if terminal_key(t["tty"]) == key), None)

    def window_start(self, now: float) -> float | None:
        """Start of the current 5h window, or None when none is open (usage in it is then zero)."""
        w = self.usage_window
        return w[0] if w and now < w[1] else None

    def window_totals(self, since: float) -> tuple[float, int]:
        """Claude's cost and output tokens since `since` (the 5h window and today are Claude's)."""
        c = o = 0
        for s in self.all_sessions():
            if not s.is_claude:
                continue
            sc, so, _ = s.totals(since)
            c += sc; o += so
        return c, o

    def folder_exists(self, path: str) -> bool:
        return os.path.isdir(path)

    def git_root(self, path: str) -> str | None:
        return git.find_root(path, self._root_cache)

    def project_of(self, folder: str) -> str:
        """Project a row belongs to: its git repo's name, else its folder's name ("" when unknown)."""
        if not folder:
            return ""
        return os.path.basename(self.git_root(folder) or folder.rstrip("/")) or folder

    def repo_candidates(self) -> dict[str, str]:
        """repo root -> owning session name, from live sessions' folders, repos one level below
        them and folders their tools touched recently."""
        now = time.time()
        best: dict[str, tuple[float, str]] = {}
        for s in self.sessions:
            if not s.live:
                continue
            cand: dict[str, float] = {}
            if s.cwd and os.path.isdir(s.cwd):
                cand[s.cwd] = 0.0
                try:
                    for e in os.scandir(s.cwd):
                        if e.is_dir() and not e.name.startswith(".") and os.path.exists(os.path.join(e.path, ".git")):
                            cand.setdefault(e.path, 0.0)
                except OSError:
                    pass
            for tr in s.transcripts:
                for d, ts in tr.dirs.items():
                    if ts > now - config.TOUCHED_DIRS_WINDOW and ts > cand.get(d, -1):
                        cand[d] = ts
            for d, ts in cand.items():
                r = self.git_root(d)
                if r and (r not in best or ts > best[r][0]):
                    best[r] = (ts, s.name if ts > 0 else "")
        return {r: name for r, (_, name) in best.items()}

    def recent_edits(self, n=40, include_closed=True) -> list[tuple]:
        """(ts, path, tool, session) newest first: tool edits plus disk changes attributed to a session."""
        rows = {}
        for s in self.all_sessions():
            if not include_closed and not s.live:
                continue
            for tr in s.transcripts:
                for ts, p, tool in tr.edits:
                    if p.startswith(config.SCRATCH_PREFIXES):
                        continue
                    if p not in rows or rows[p][0] < ts:
                        rows[p] = (ts, p, tool, s)
        live = sorted([s for s in self.all_sessions() if s.live and s.cwd], key=lambda s: -len(s.cwd))
        for p, m in self.disk.items():
            if p in rows and rows[p][0] >= m - 5:
                continue
            owner = self._owner(p, live)
            if owner:
                prev = rows.get(p)
                rows[p] = (m, p, prev[2] if prev and m - prev[0] < 5 else "disk", owner)
        return sorted(rows.values(), key=lambda r: -r[0])[:n]

    @staticmethod
    def _owner(p: str, live: list[Session]) -> Session | None:
        """The live session that touched the file's folder most specifically (latest wins a tie)."""
        best, best_key = None, (-1, 0.0)
        for s in live:
            for tr in s.transcripts:
                for d, ts in tr.dirs.items():
                    if p.startswith(d + "/") and (len(d), ts) > best_key:
                        best, best_key = s, (len(d), ts)
        if best:
            return best
        return next((s for s in live if p.startswith(s.cwd.rstrip("/") + "/")), None)
