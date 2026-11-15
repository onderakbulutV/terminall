#!/usr/bin/env python3
"""terminALL — Claude Code sessions and terminals in one live dashboard (macOS terminal).

Reads local files under ~/.claude; makes no API calls and never writes to ~/.claude.
The only write: sending text from the message field to the selected session's Terminal.app tab.
Costs are "what it would cost on the API" estimates; a Max plan has no per-token charges.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import subprocess
import sys
import threading
import time
import zlib
from dataclasses import dataclass, field
from datetime import datetime, timezone

CLAUDE_DIR = os.path.expanduser("~/.claude")
PROJECTS_DIR = os.path.join(CLAUDE_DIR, "projects")
SESSIONS_DIR = os.path.join(CLAUDE_DIR, "sessions")
HOME = os.path.expanduser("~")

# ---------------------------------------------------------------- pricing
# $/MTok: (input, output, cache_read). Cache writes: 5m = 1.25x input, 1h = 2x input.
PRICES = {
    "claude-fable-5-2": (8, 40, 0.20), "claude-mythos-5-2": (8, 40, 0.20),
    "claude-fable-5-1": (10, 50, 0.25), "claude-mythos-5-1": (10, 50, 0.25),
    "claude-fable-5": (10, 50, 1.0), "claude-mythos-5": (10, 50, 1.0),
    "claude-opus-5-5": (4, 20, 0.20), "claude-opus-5": (5, 25, 0.50),
    "claude-opus-4-8": (5, 25, 0.50), "claude-opus-4-7": (5, 25, 0.50),
    "claude-opus-4-6": (5, 25, 0.50), "claude-opus-4-5": (5, 25, 0.50),
    "claude-opus-4-1": (15, 75, 1.50), "claude-opus-4": (15, 75, 1.50),
    "claude-sonnet-5-5": (2, 10, 0.10), "claude-sonnet-5": (2, 10, 0.20),
    "claude-sonnet-4-6": (3, 15, 0.30), "claude-sonnet-4-5": (3, 15, 0.30),
    "claude-sonnet-4": (3, 15, 0.30),
    "claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-haiku-4-5": (1, 5, 0.10),
    "claude-3-5-haiku": (0.8, 4, 0.08),
}
_PRICE_KEYS = sorted(PRICES, key=len, reverse=True)


def price_for(model: str):
    m = (model or "").split("[")[0]
    for k in _PRICE_KEYS:
        if m == k or m.startswith(k + "-"):
            return PRICES[k]
    return None


def usage_cost(model: str, u: dict, speed: str | None = None) -> float:
    p = price_for(model)
    if not p:
        return 0.0
    inp, out, cr = p
    cc = u.get("cache_creation") or {}
    w1 = cc.get("ephemeral_1h_input_tokens", 0) or 0
    w5 = cc.get("ephemeral_5m_input_tokens", 0) or 0
    if not cc:
        w5 = u.get("cache_creation_input_tokens", 0) or 0
    i = u.get("input_tokens", 0) or 0
    r = u.get("cache_read_input_tokens", 0) or 0
    o = u.get("output_tokens", 0) or 0
    if (model or "").startswith("claude-haiku-5-5") and i + r + w1 + w5 > 100_000:
        inp, out, cr = 0.50, 2.50, 0.05
    c = (i * inp + o * out + r * cr + w5 * inp * 1.25 + w1 * inp * 2.0) / 1e6
    return c * 2 if speed == "fast" else c


def message_cost(msg: dict) -> tuple[float, int, int]:
    """(cost, output tokens, total tokens) — advisor iterations included."""
    model = msg.get("model") or ""
    u = msg.get("usage") or {}
    speed = u.get("speed")
    its = u.get("iterations") or []
    parts = []
    if its:
        for it in its:
            parts.append((it.get("model") or model, it))
    else:
        parts.append((model, u))
    cost = out = tot = 0
    for m, x in parts:
        cost += usage_cost(m, x, speed)
        o = x.get("output_tokens", 0) or 0
        out += o
        tot += o + (x.get("input_tokens", 0) or 0) + (x.get("cache_read_input_tokens", 0) or 0) \
            + (x.get("cache_creation_input_tokens", 0) or 0)
    return cost, out, tot


# ---------------------------------------------------------------- helpers
def parse_ts(s) -> float:
    if not s:
        return 0.0
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


def ago(ts: float, now: float | None = None) -> str:
    if not ts:
        return "-"
    d = max(0, int((now or time.time()) - ts))
    if d < 60:
        return f"{d}s"
    if d < 3600:
        return f"{d // 60}m"
    if d < 86400:
        return f"{d // 3600}h {d % 3600 // 60}m"
    return f"{d // 86400}d"


def fmt_dur(sec: float) -> str:
    sec = max(0, int(sec))
    if sec < 60:
        return f"{sec}s"
    if sec < 3600:
        return f"{sec // 60}m {sec % 60}s" if sec < 600 else f"{sec // 60}m"
    return f"{sec // 3600}h {sec % 3600 // 60}m"


def short_path(p: str, base: str | None = None) -> str:
    if not p:
        return ""
    if base and p.startswith(base.rstrip("/") + "/"):
        return p[len(base.rstrip("/")) + 1:]
    if p.startswith(HOME):
        return "~" + p[len(HOME):]
    return p


def fmt_tok(n: int) -> str:
    if n >= 1_000_000_000:
        return f"{n / 1e9:.1f}B"
    if n >= 1_000_000:
        return f"{n / 1e6:.1f}M"
    if n >= 1_000:
        return f"{n / 1e3:.1f}K"
    return str(n)


def one_line(s: str, n: int = 90) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


EDIT_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
_PATH_RE = None


def extract_dirs(inp: dict) -> set[str]:
    """Extracts folders from absolute paths in a tool input (used to attribute disk changes to a session)."""
    global _PATH_RE
    import re
    if _PATH_RE is None:
        _PATH_RE = re.compile(r'"(/(?:Users|Volumes|opt|private)/[^"\n]+)"|\'(/(?:Users|Volumes|opt|private)/[^\'\n]+)\'|(/(?:Users|Volumes|opt|private)/[^\s"\';|&)]+)')
    out = set()
    for v in inp.values():
        if not isinstance(v, str) or "/" not in v:
            continue
        for m in _PATH_RE.finditer(v):
            p = (m.group(1) or m.group(2) or m.group(3) or "").rstrip("/")
            if not p:
                continue
            base = os.path.basename(p)
            out.add(os.path.dirname(p) if "." in base else p)
    return out


def tool_summary(name: str, inp: dict) -> str:
    inp = inp or {}
    if name == "Bash":
        return inp.get("description") or inp.get("command") or ""
    for k in ("file_path", "notebook_path", "path"):
        if inp.get(k):
            return short_path(inp[k])
    for k in ("pattern", "description", "url", "query", "skill", "prompt"):
        if inp.get(k):
            return str(inp[k])
    return ""


# ---------------------------------------------------------------- transcript tracking
@dataclass
class Event:
    ts: float
    tool: str
    text: str
    agent: bool = False
    path: str = ""
    kind: str = "tool"          # tool / prompt
    done: float = 0.0           # when the tool result arrived
    error: bool = False


@dataclass
class Transcript:
    path: str
    offset: int = 0
    msgs: dict = field(default_factory=dict)        # id -> (ts, cost, out, tot, model)
    title: str = ""
    last_prompt: str = ""
    model: str = ""
    cwd: str = ""
    last_ts: float = 0.0
    events: list = field(default_factory=list)      # Event
    edits: list = field(default_factory=list)       # (ts, path, tool)
    pending: dict = field(default_factory=dict)     # tool_use_id -> Event
    dirs: dict = field(default_factory=dict)        # touched folder -> ts
    last_kind: str = ""                             # "tool" / "text" / "user"
    turns: list = field(default_factory=list)       # [ts, "user"/"assistant", text]
    last_stop: str = ""                             # stop_reason of the latest assistant message
    desc: str = ""                                  # subagent description (from .meta.json)
    meta_loaded: bool = False

    def agent_running(self, now: float, stale: float = 900) -> bool:
        """Subagent transcript: still running unless its last assistant message ended the turn."""
        return bool(self.last_ts) and self.last_stop != "end_turn" and now - self.last_ts < stale

    def update(self, is_agent: bool = False):
        try:
            size = os.path.getsize(self.path)
        except OSError:
            return
        if size < self.offset:  # file shrank / was rewritten
            self.__init__(self.path)
        if size == self.offset:
            return
        with open(self.path, "rb") as f:
            f.seek(self.offset)
            chunk = f.read()
        end = chunk.rfind(b"\n")
        if end < 0:
            return
        self.offset += end + 1
        for raw in chunk[: end + 1].splitlines():
            self._line(raw, is_agent)
        if len(self.events) > 1500:
            self.events = self.events[-1000:]
        if len(self.turns) > 60:
            self.turns = self.turns[-40:]
        if len(self.edits) > 200:
            self.edits = self.edits[-200:]

    def _line(self, raw: bytes, is_agent: bool):
        head = raw[:400]
        if not any(t in raw for t in (b'"type":"assistant"', b'"type":"user"', b'"type":"ai-title"',
                                      b'"type":"last-prompt"')):
            return
        if b'"type":"api-request' in head or b'"type":"file-history' in head:
            return
        try:
            d = json.loads(raw)
        except Exception:
            return
        t = d.get("type")
        if t == "ai-title":
            self.title = d.get("aiTitle") or self.title
            return
        if t == "last-prompt":
            self.last_prompt = d.get("lastPrompt") or self.last_prompt
            return
        ts = parse_ts(d.get("timestamp"))
        if ts:
            self.last_ts = max(self.last_ts, ts)
        if d.get("cwd"):
            self.cwd = d["cwd"]
        m = d.get("message") or {}
        content = m.get("content")
        if t == "assistant":
            if m.get("stop_reason"):
                self.last_stop = m["stop_reason"]
            elif any(isinstance(b, dict) and b.get("type") == "tool_use" for b in content or []):
                self.last_stop = "tool_use"
            model = m.get("model") or ""
            if model and model != "<synthetic>":
                self.model = model
                mid = m.get("id") or d.get("uuid")
                c, o, tot = message_cost(m)
                prev = self.msgs.get(mid)
                self.msgs[mid] = (prev[0] if prev else ts, c, o, tot, model)
            for blk in content if isinstance(content, list) else []:
                bt = blk.get("type")
                if bt == "tool_use":
                    name = blk.get("name") or "?"
                    inp = blk.get("input") or {}
                    ev = Event(ts, name, one_line(tool_summary(name, inp), 120), is_agent,
                               path=inp.get("file_path") or inp.get("notebook_path") or "")
                    self.events.append(ev)
                    self.pending[blk.get("id")] = ev
                    for dd in extract_dirs(inp):
                        self.dirs[dd] = ts
                    if len(self.dirs) > 400:
                        for k, _ in sorted(self.dirs.items(), key=lambda kv: kv[1])[:100]:
                            self.dirs.pop(k, None)
                    self.last_kind = "tool"
                    if name in EDIT_TOOLS:
                        p = inp.get("file_path") or inp.get("notebook_path")
                        if p:
                            self.edits.append((ts, p, name))
                elif bt == "text" and (blk.get("text") or "").strip():
                    self.last_kind = "text"
                    txt = blk["text"].strip()
                    if self.turns and self.turns[-1][1] == "assistant":
                        self.turns[-1][2] += "\n\n" + txt
                        self.turns[-1][0] = ts
                    else:
                        self.turns.append([ts, "assistant", txt])
        elif t == "user":
            prompt = None
            if isinstance(content, list):
                has_result = False
                for blk in content:
                    if isinstance(blk, dict) and blk.get("type") == "tool_result":
                        has_result = True
                        ev = self.pending.pop(blk.get("tool_use_id"), None)
                        if ev:
                            ev.done = ts or time.time()
                            ev.error = bool(blk.get("is_error"))
                if not has_result:
                    prompt = " ".join(b.get("text", "") for b in content
                                      if isinstance(b, dict) and b.get("type") == "text")
            elif isinstance(content, str):
                prompt = content
            if prompt is not None and not d.get("isMeta"):
                self.last_kind = "user"
                if len(self.pending) > 50:
                    self.pending.clear()
                ptxt = prompt.strip()
                if ptxt and not ptxt.startswith("<") and not ptxt.startswith("[Request interrupted"):
                    self.events.append(Event(ts, "prompt", one_line(ptxt, 160), is_agent, kind="prompt"))
                    self.turns.append([ts, "user", ptxt])


# ---------------------------------------------------------------- session model
SESSION_COLORS = ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"]
@dataclass
class Session:
    sid: str
    name: str
    cwd: str
    live: bool
    status: str
    pid: int | None
    tty: str
    started: float
    status_since: float
    main: Transcript | None
    agents: list

    @property
    def transcripts(self):
        return ([self.main] if self.main else []) + self.agents

    @property
    def title(self):
        return (self.main.title if self.main else "") or ""

    def totals(self, since: float = 0.0):
        c = o = tot = 0
        for tr in self.transcripts:
            for ts, mc, mo, mt, _ in tr.msgs.values():
                if ts >= since:
                    c += mc; o += mo; tot += mt
        return c, o, tot

    @property
    def last_ts(self):
        return max([t.last_ts for t in self.transcripts] + [0])

    @property
    def model(self):
        return self.main.model if self.main else ""

    def events(self):
        ev = [e for tr in self.transcripts for e in tr.events]
        ev.sort(key=lambda e: e.ts)
        return ev

    @property
    def color(self) -> str:
        return SESSION_COLORS[zlib.crc32(self.sid.encode()) % len(SESSION_COLORS)]

    def spark(self, now: float, n: int = 12, span: float = 1800) -> list[int]:
        """Number of actions in the last `span` seconds, in n buckets (oldest to newest)."""
        b = [0] * n
        start = now - span
        for tr in self.transcripts:
            for e in tr.events:
                if e.ts >= start:
                    b[min(n - 1, int((e.ts - start) / span * n))] += 1
        return b

    def activity(self) -> tuple[str, str]:
        """(status label, what it is doing)"""
        if not self.live:
            return "closed", one_line(self.title or self.main.last_prompt if self.main else "", 80)
        pend = [e for tr in self.transcripts for e in tr.pending.values()]
        pend.sort(key=lambda e: e.ts)
        now = time.time()
        running = sorted((a for a in self.agents if a.agent_running(now)), key=lambda a: a.last_ts)
        main_pend = [e for e in (self.main.pending.values() if self.main else [])
                     if e.tool not in ("Agent", "Task")]
        if running and not main_pend and self.status in ("busy", "idle"):
            a = running[-1]
            what = a.desc or "subagent"
            if len(running) > 1:
                what = f"{len(running)} subagents ({', '.join(x.desc or 'subagent' for x in running)})"
            cur = sorted(a.pending.values(), key=lambda e: e.ts)
            tail = f" · {cur[-1].tool}: {cur[-1].text}" if cur else ""
            if self.status == "busy":
                return "working", f"⤷ waiting for subagent: {what}{tail}"
            return "idle", f"⤷ subagent running in background: {what}{tail}"
        if self.status == "busy":
            if pend:
                e = pend[-1]
                pre = "⤷ agent · " if e.agent else ""
                return "working", f"{pre}{e.tool}: {e.text}"
            if self.main and self.main.last_kind == "text":
                return "working", "writing reply…"
            return "working", "thinking…"
        if self.status == "waiting":
            if pend:
                e = pend[-1]
                return "input?", f"waiting for your answer · {e.tool}: {e.text}"
            return "input?", "waiting for your answer"
        if pend and time.time() - pend[-1].ts < 3600:
            e = pend[-1]
            return "input?", f"{e.tool}: {e.text}"
        return "idle", "waiting for input"


def find_transcript(sid: str) -> str | None:
    hits = glob.glob(os.path.join(PROJECTS_DIR, "*", f"{sid}.jsonl"))
    if not hits:
        return None
    return max(hits, key=lambda p: os.path.getmtime(p))


def ps_info(pids: list[int]) -> dict[int, tuple[str, str]]:
    if not pids:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,tty=,comm=", "-p", ",".join(map(str, pids))],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return {}
    res = {}
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) >= 3 and parts[0].isdigit():
            res[int(parts[0])] = (parts[1], parts[2])
    return res


class Store:
    """Collects all data; each tick reads only the lines appended to files since the last read."""

    def __init__(self, recent_hours: float = 24):
        self.recent_hours = recent_hours
        self.tr: dict[str, Transcript] = {}
        self.sessions: list[Session] = []
        self.lock = threading.RLock()
        self._last_glob = 0.0
        self._recent_paths: list[str] = []
        self._last_disk = 0.0
        self._last_git = 0.0
        self._root_cache: dict = {}
        self.commits: list[dict] = []
        self.disk: dict[str, float] = {}           # file -> mtime (in live session folders)
        self.flow_extra: list[dict] = []           # status changes, sends from the dashboard, etc.
        self._prev_status: dict = {}
        self._status_init = False
        self.terms: list[dict] = []
        self._last_terms = 0.0
        self._term_prev: dict = {}
        self._terms_init = False

    def add_flow(self, ts: float, sid: str, name: str, kind: str, text: str = "", color: str = ""):
        with self.lock:
            self.flow_extra.append(dict(ts=ts, sid=sid, name=name, kind=kind, text=text, color=color))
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
                    if s.status == "busy":
                        self.add_flow(at, sid, s.name, "start", "started working", s.color)
                    elif prev[0] == "busy":
                        self.add_flow(at, sid, s.name, "done", f"finished · {fmt_dur(at - prev[1])}", s.color)
            for sid, (st, since, name, color) in self._prev_status.items():
                if sid not in cur:
                    self.add_flow(now, sid, name, "close", "closed", color)
        self._prev_status = {sid: (s.status, s.status_since or now, s.name, s.color) for sid, s in cur.items()}
        self._status_init = True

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
        sel = next((s for s in self.sessions if s.sid == sid), None) if sid else None
        for c in self.commits:
            if c["ts"] >= since and (not sid or (sel and c["owner"] == sel.name)):
                items.append(("commit", c["ts"], names.get(c["owner"]), c))
        items.sort(key=lambda x: -x[1])
        return items[:limit]

    def _get(self, path: str, agent=False) -> Transcript:
        t = self.tr.get(path)
        if t is None:
            t = self.tr[path] = Transcript(path)
        t.update(is_agent=agent)
        return t

    def refresh(self):
        with self.lock:
            self._refresh()
            repos = self._repo_candidates() if time.time() - self._last_git > 10 else None
        if repos is not None:  # git runs outside the lock so the UI never freezes
            commits = git_commits(repos)
            with self.lock:
                self.commits = commits
                self._last_git = time.time()
        if time.time() - self._last_terms > 2.5:
            terms = scan_terminals()          # ps/lsof/osascript outside the lock
            with self.lock:
                self._update_terms(terms, time.time())
                self._last_terms = time.time()

    def _update_terms(self, terms: list[dict], now: float):
        seen = set()
        color = "#56d4dd"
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
                t["cmd"] = prev["cmd"]   # the prompt line scrolled off: the command is still running, keep the old one
            key = t["cmd"] if not t["idle"] else None
            start = prev["start"] if prev and prev["key"] == key and key else now - t["run_sec"]
            t["run_sec"] = int(now - start) if key else 0
            name = f"⌨ {t['label']}"
            if self._terms_init:
                if prev is None:
                    self.add_flow(now, "term:" + tty, name, "topen", "terminal opened", color)
                elif prev["key"] != key:
                    if prev["key"]:
                        self.add_flow(now, "term:" + tty, name, "tdone",
                                      f"finished: {prev['cmd']} · {fmt_dur(now - prev['start'])}", color)
                    if key:
                        self.add_flow(start, "term:" + tty, name, "tstart", f"started: {t['cmd']}", color)
            self._term_prev[tty] = dict(hash=h, changed=t["changed"], key=key, cmd=t["cmd"],
                                        start=start, label=t["label"], changes=changes)
        for tty in list(self._term_prev):
            if tty not in seen:
                if self._terms_init:
                    self.add_flow(now, "term:" + tty, f"⌨ {self._term_prev[tty]['label']}", "tclose", "terminal closed", color)
                self._term_prev.pop(tty)
        self.terms = terms
        self._terms_init = True

    def _repo_candidates(self) -> dict:
        """Live sessions' folders, repos one level below them and folders touched in the last 48 hours."""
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
                    if ts > now - 48 * 3600 and ts > cand.get(d, -1):
                        cand[d] = ts
            for d, ts in cand.items():
                r = git_root(d, self._root_cache)
                if r and (r not in best or ts > best[r][0]):
                    best[r] = (ts, s.name if ts > 0 else "")
        return {r: name for r, (_, name) in best.items()}

    def _refresh(self):
        now = time.time()
        # live session records
        live = {}
        for f in glob.glob(os.path.join(SESSIONS_DIR, "*.json")):
            try:
                with open(f) as fh:
                    d = json.load(fh)
            except Exception:
                continue
            if d.get("sessionId") and d.get("pid"):
                live[d["sessionId"]] = d
        info = ps_info([int(d["pid"]) for d in live.values()])
        # transcripts changed in the last X hours (rescanned every 10 s)
        if now - self._last_glob > 10:
            cut = now - self.recent_hours * 3600
            paths = []
            for p in glob.glob(os.path.join(PROJECTS_DIR, "*", "*.jsonl")):
                try:
                    if os.path.getmtime(p) >= cut:
                        paths.append(p)
                except OSError:
                    pass
            self._recent_paths = paths
            self._last_glob = now

        sessions = []
        seen = set()
        for sid, d in live.items():
            pid = int(d["pid"])
            pi = info.get(pid)
            alive = pi is not None and "claude" in pi[1].lower() or (pi is not None and "node" in pi[1].lower())
            path = find_transcript(sid)
            sessions.append(self._build(sid, path, d, alive, pi[0] if pi else "-"))
            seen.add(sid)
        for p in self._recent_paths:
            sid = os.path.basename(p)[:-6]
            if sid not in seen:
                s = self._build(sid, p, None, False, "-")
                if s.main and s.main.msgs:
                    sessions.append(s)
                seen.add(sid)
        self.sessions = sessions
        self._track_status(sessions, now)
        if now - self._last_disk > 8:
            disk = {}
            for root in {s.cwd for s in sessions if s.live and s.cwd}:
                disk.update(scan_mtimes(root, now - self.recent_hours * 3600))
            self.disk = disk
            self._last_disk = now

    def _build(self, sid, path, d, alive, tty) -> Session:
        main = self._get(path) if path else None
        agents = []
        if path:
            for ap in glob.glob(os.path.join(path[:-6], "subagents", "*.jsonl")):
                at = self._get(ap, agent=True)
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
        )

    def snapshot(self, include_closed: bool):
        with self.lock:
            ss = list(self.sessions)
        if not include_closed:
            ss = [s for s in ss if s.live]
        order = {"working": 0, "input?": 1, "idle": 2, "closed": 3}
        ss.sort(key=lambda s: (order.get(s.activity()[0], 9), -s.last_ts))
        return ss

    def all_sessions(self):
        with self.lock:
            return list(self.sessions)

    def window_totals(self, since: float):
        c = o = 0
        for s in self.all_sessions():
            sc, so, _ = s.totals(since)
            c += sc; o += so
        return c, o

    @staticmethod
    def _owner(p: str, live: list):
        """Attribute the file to the live session that touched its folder most deeply (latest wins a tie)."""
        best, best_key = None, (-1, 0.0)
        for s in live:
            for tr in s.transcripts:
                for d, ts in tr.dirs.items():
                    if p.startswith(d + "/") and (len(d), ts) > best_key:
                        best, best_key = s, (len(d), ts)
        if best:
            return best
        return next((s for s in live if p.startswith(s.cwd.rstrip("/") + "/")), None)

    def recent_edits(self, n=40, include_closed=True):
        rows = {}
        for s in self.all_sessions():
            if not include_closed and not s.live:
                continue
            for tr in s.transcripts:
                for ts, p, tool in tr.edits:
                    if p.startswith(("/private/tmp/claude-", "/tmp/claude-")):
                        continue  # Claude scratchpad files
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


SKIP_DIRS = {"node_modules", "build", "Build", "DerivedData", "Pods", "dist", "target", "venv", ".venv",
             "__pycache__", "vendor", "Carthage", "out", "coverage", "tmp", "cache", "Cache"}


NOISE_EXT = (".log", ".db", ".db-journal", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".pyc", ".lock",
             ".tmp", ".swp", ".pid", ".sock")


def scan_mtimes(root: str, since: float, max_depth: int = 6, max_entries: int = 40000) -> dict[str, float]:
    """Files under root changed after `since` (hidden/build folders skipped)."""
    found: dict[str, float] = {}
    if not root or not os.path.isdir(root) or root.rstrip("/") == HOME:
        return found
    stack = [(root, 0)]
    seen = 0
    while stack and seen < max_entries:
        d, depth = stack.pop()
        try:
            it = os.scandir(d)
        except OSError:
            continue
        with it:
            for e in it:
                seen += 1
                n = e.name
                if n.startswith("."):
                    continue
                try:
                    if e.is_dir(follow_symlinks=False):
                        if depth < max_depth and n not in SKIP_DIRS and not n.endswith((".xcassets", ".app", ".xcarchive")):
                            stack.append((e.path, depth + 1))
                    elif e.is_file(follow_symlinks=False):
                        if n.endswith(NOISE_EXT):
                            continue
                        m = e.stat().st_mtime
                        if m >= since:
                            found[e.path] = m
                except OSError:
                    pass
    return found


def git_root(d: str, cache: dict) -> str | None:
    start = d
    chain = []
    while d and d.startswith(HOME + "/"):
        if d in cache:
            r = cache[d]
            break
        chain.append(d)
        if os.path.exists(os.path.join(d, ".git")):
            r = d
            break
        d = os.path.dirname(d)
    else:
        r = None
    for c in chain:
        cache[c] = r
    return r


def _git(root: str, *args: str) -> str:
    env = dict(os.environ, GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0")
    try:
        return subprocess.run(["git", "-C", root, *args], capture_output=True, text=True,
                              timeout=4, env=env).stdout
    except Exception:
        return ""


def git_commits(repos: dict, days: int = 7, per_repo: int = 15, limit: int = 60) -> list[dict]:
    """repos: root folder -> session name. Returns recent commits (all branches). Read-only."""
    out = []
    for root, owner in list(repos.items())[:25]:
        log = _git(root, "log", "--branches", "--remotes", "--tags", "--date-order", f"-n{per_repo}", f"--since={days} days ago",
                   "--format=%H%x1f%ct%x1f%an%x1f%D%x1f%s%x1f%b%x1e")
        if not log.strip():
            continue
        unpushed = set()
        if _git(root, "remote").strip():
            unpushed = set(_git(root, "rev-list", "--branches", "--not", "--remotes", "-n", "300").split())
        for rec in log.split("\x1e"):
            f = rec.strip("\n").split("\x1f")
            if len(f) < 6:
                continue
            h, ct, an, refs, subj, body = f[:6]
            low = body.lower()
            tags = [r.strip()[5:] for r in refs.split(",") if r.strip().startswith("tag: ")]
            out.append(dict(hash=h, ts=int(ct or 0), author=an, tags=tags, subject=subj,
                            claude="co-authored-by: claude" in low or "generated with [claude code]" in low,
                            unpushed=h in unpushed, repo=os.path.basename(root), root=root, owner=owner))
    out.sort(key=lambda c: -c["ts"])
    return out[:limit]


SEND_SCRIPT = """
on run argv
    set targetTty to item 1 of argv
    set msg to item 2 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with t in tabs of w
                    if tty of t is targetTty then
                        do script msg in t
                        return "ok"
                    end if
                end repeat
            end try
        end repeat
    end tell
    return "notfound"
end run
"""


def clean_command(text: str) -> str:
    """Single line; newlines and control characters are dropped."""
    text = text.replace("\r", " ").replace("\n", " ").replace("\t", " ")
    return "".join(ch for ch in text if ch.isprintable()).strip()


def claude_in_foreground(tty: str) -> bool:
    """Is claude the foreground process of the tty? (If not, the text would reach the shell — don't send.)"""
    try:
        out = subprocess.run(["ps", "-o", "stat=,comm=", "-t", tty.replace("/dev/", "")],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return False
    for line in out.splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2 and "+" in parts[0] and "claude" in parts[1].lower():
            return True
    return False


def send_to_tty(tty: str, text: str) -> tuple[bool, str]:
    """Types the text into the Terminal.app tab with the matching tty. Claude puts it in its input box but
    does not submit it (it looks like a paste); a separate empty send (text="") acts as a single Enter."""
    if not tty or tty == "-":
        return False, "This session's terminal is unknown"
    dev = tty if tty.startswith("/dev/") else "/dev/" + tty
    if not claude_in_foreground(dev):
        return False, f"{tty}: claude is not in the foreground — not sent (so it can't reach the shell)"
    try:
        r = subprocess.run(["osascript", "-", dev, text], input=SEND_SCRIPT, capture_output=True,
                           text=True, timeout=15)
    except Exception as e:
        return False, f"osascript error: {e}"
    res = (r.stdout or "").strip()
    if r.returncode != 0:
        err = (r.stderr or "").strip()
        if "-1743" in err or "Not authorized" in err:
            return False, "macOS denied access: System Settings › Privacy & Security › Automation › allow Terminal"
        return False, f"osascript: {one_line(err, 120)}"
    if res == "notfound":
        return False, f"{tty} was not found in a Terminal.app tab (iTerm and other terminals are not supported)"
    return True, "sent"


SCREEN_SCRIPT = """
on run argv
    set targetTty to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with t in tabs of w
                    if tty of t is targetTty then return history of t
                end repeat
            end try
        end repeat
    end tell
    return ""
end run
"""


def text_waiting_in_input(tty: str, text: str) -> tuple[bool, str]:
    """Is this text waiting on the last '❯' line (Claude's input line) of the terminal screen?
    With a menu/prompt open the last '❯' line is an option ("❯ 1. ..."); once the text ran the line is empty."""
    dev = tty if tty.startswith("/dev/") else "/dev/" + tty
    try:
        r = subprocess.run(["osascript", "-", dev], input=SCREEN_SCRIPT, capture_output=True, text=True, timeout=10)
    except Exception as e:
        return False, f"could not read the screen: {e}"
    lines = [ln for ln in (r.stdout or "").splitlines()[-80:] if ln.strip()]
    idx = max((i for i, ln in enumerate(lines) if ln.lstrip().startswith("❯")), default=-1)
    if idx < 0:
        return False, "input line not found"
    tail = []
    for ln in lines[idx: idx + 8]:
        if ln.strip().startswith(("⏵", "───")) or set(ln.strip()) <= set("─ "):
            break
        tail.append(ln)
    screen = "".join("".join(tail).split()).lstrip("❯")
    want = "".join(text.split())[:40]
    if want and want in screen:
        return True, ""
    if re.match(r"^\s*❯\s*\d+\.", lines[idx]):
        return False, "a menu/prompt is open on screen"
    if not screen:
        return False, "input line is empty — the message may have already run"
    return False, "the input line holds different text"


# ---------------------------------------------------------------- plain terminals
TABS_SCRIPT = """
on run argv
    set RS to (ASCII character 30)
    set US to (ASCII character 31)
    set out to ""
    tell application "Terminal"
        repeat with wi from 1 to count of windows
            try
                set w to window wi
                set wname to name of w
                repeat with ti from 1 to count of tabs of w
                    set t to tty of tab ti of w
                    if argv contains t then
                        set c to (contents of tab ti of w) as text
                        if length of c > 4000 then set c to text -4000 thru -1 of c
                        set ctitle to ""
                        try
                            set ctitle to custom title of tab ti of w
                        end try
                        set out to out & t & US & ctitle & US & wname & US & c & RS
                    end if
                end repeat
            end try
        end repeat
    end tell
    return out
end run
"""
SHELLS = {"zsh", "bash", "fish", "sh", "tcsh", "nu", "dash"}
PROMPT_RE = re.compile(r"^[\w.-]+@[\w.-]+ .*?[%$#](?:\s(.*))?$")   # default zsh/bash prompt: user@host … %
GENERIC_TITLES = {"terminal", "zsh", "-zsh", "bash", "-bash", "login", ""}


def etime_sec(v: str) -> int:
    try:
        d = 0
        if "-" in v:
            dd, v = v.split("-", 1)
            d = int(dd)
        parts = [int(x) for x in v.split(":")]
        while len(parts) < 3:
            parts.insert(0, 0)
        return d * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
    except Exception:
        return 0


def short_cmd(args: str, n: int = 70) -> str:
    toks = []
    for tk in args.split()[:10]:
        if tk.startswith("/") and len(tk) > 1:
            tk = os.path.basename(tk.rstrip("/")) or tk
        toks.append(tk)
    return one_line(" ".join(toks), n)


def scan_terminals() -> list[dict]:
    """Every tty not running Claude (Terminal, iTerm, VS Code…). Title/screen are read from Terminal.app only."""
    try:
        out = subprocess.run(["ps", "-ax", "-o", "pid=,pgid=,tpgid=,etime=,tty=,args="],
                             capture_output=True, text=True, timeout=4).stdout
    except Exception:
        return []
    by_tty: dict[str, list] = {}
    for line in out.splitlines():
        parts = line.split(None, 5)
        if len(parts) < 6 or parts[4] in ("??", "-") or not parts[4].startswith("tty"):
            continue
        pid, pgid, tpgid, et, tty, args = parts
        name = os.path.basename(args.split()[0]).lstrip("-") if args.split() else ""
        by_tty.setdefault(tty, []).append(dict(pid=int(pid), pgid=int(pgid), tpgid=int(tpgid),
                                               sec=etime_sec(et), args=args, name=name))
    terms = []
    for tty, procs in by_tty.items():
        names = {p["name"] for p in procs}
        if "claude" in names or any("terminall.py" in p["args"] for p in procs):
            continue   # Claude sessions are listed separately; terminALL's own window is skipped
        shells = [p for p in procs if p["name"] in SHELLS]
        shell = min(shells, key=lambda p: p["pid"]) if shells else None
        tpgid = procs[0]["tpgid"]
        fg = [p for p in procs if p["pgid"] == tpgid]
        leader = next((p for p in fg if p["pid"] == tpgid), fg[0] if fg else shell)
        idle = leader is None or leader["name"] in SHELLS or leader["name"] == "login"
        terms.append(dict(tty=tty, idle=idle, cmd="" if idle else short_cmd(leader["args"]),
                          fg_pid=None if idle else leader["pid"], run_sec=0 if idle else leader["sec"],
                          shell_pid=shell["pid"] if shell else (leader["pid"] if leader else 0),
                          open_sec=shell["sec"] if shell else 0, cwd="", title="", window="",
                          screen=[], known=False))
    if not terms:
        return terms
    # folders
    pids = [str(t["fg_pid"] or t["shell_pid"]) for t in terms if (t["fg_pid"] or t["shell_pid"])]
    cwd = {}
    try:
        lo = subprocess.run(["lsof", "-a", "-d", "cwd", "-Fn", "-p", ",".join(pids)],
                            capture_output=True, text=True, timeout=4).stdout
        cur = None
        for ln in lo.splitlines():
            if ln.startswith("p"):
                cur = int(ln[1:])
            elif ln.startswith("n") and cur:
                cwd[cur] = ln[1:]
    except Exception:
        pass
    # Terminal.app title + screen
    tabs = {}
    try:
        r = subprocess.run(["osascript", "-", *["/dev/" + t["tty"] for t in terms]], input=TABS_SCRIPT,
                           capture_output=True, text=True, timeout=8)
        for rec in r.stdout.split("\x1e"):
            f = rec.split("\x1f")
            if len(f) >= 4:
                tabs[f[0].strip().replace("/dev/", "")] = f
    except Exception:
        pass
    for t in terms:
        t["cwd"] = cwd.get(t["fg_pid"] or t["shell_pid"]) or cwd.get(t["shell_pid"], "")
        f = tabs.get(t["tty"])
        if f:
            t["known"] = True
            t["title"] = f[1].strip()
            t["window"] = re.sub(r"\s+—\s+\d+×\d+$", "", f[2].strip())
            t["screen"] = [ln.rstrip() for ln in f[3].splitlines() if ln.strip()][-40:]
        base = os.path.basename((t["cwd"] or "").rstrip("/"))
        t["label"] = (t["title"] if t["title"].lower() not in GENERIC_TITLES else "") or base or t["tty"]
        sc = t["screen"]
        typed = [m.group(1).strip() for m in (PROMPT_RE.match(ln) for ln in sc) if m and (m.group(1) or "").strip()]
        t["last_cmd"] = one_line(typed[-1], 120) if typed else ""
        if not t["idle"] and sc and (m := PROMPT_RE.match(next((ln for ln in reversed(sc) if PROMPT_RE.match(ln)), ""))):
            typed_now = re.sub(r"^cd\s+(?:'[^']*'|\"[^\"]*\"|\S+)\s*&&\s*", "", (m.group(1) or "").strip())
            if typed_now:
                t["cmd"] = one_line(typed_now, 70)   # from the screen: the typed command, loops/pipes included
                t["typed"] = True
        outs = [ln for ln in sc if not PROMPT_RE.match(ln)]
        t["last"] = outs[-1] if outs else (sc[-1] if sc else "")
    terms.sort(key=lambda t: t["tty"])
    return terms


CREATE_SCRIPT = """
on run argv
    set p to item 1 of argv
    set mode to item 2 of argv
    set ttl to item 3 of argv
    set cmd to "cd " & quoted form of p
    if mode is "claude" then set cmd to cmd & " && claude"
    tell application "Terminal"
        set t to do script cmd
        if ttl is not "" then set custom title of t to ttl
        return tty of t
    end tell
end run
"""
FOCUS_SCRIPT = """
on run argv
    set target to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with ti from 1 to count of tabs of w
                    if tty of tab ti of w is target then
                        set selected of tab ti of w to true
                        set index of w to 1
                        activate
                        return "ok"
                    end if
                end repeat
            end try
        end repeat
    end tell
    return "notfound"
end run
"""


def _osa(script: str, *args: str, timeout: float = 15) -> tuple[bool, str]:
    try:
        r = subprocess.run(["osascript", "-", *args], input=script, capture_output=True, text=True, timeout=timeout)
    except Exception as e:
        return False, f"osascript error: {e}"
    if r.returncode != 0:
        err = (r.stderr or "").strip()
        if "-1743" in err or "Not authorized" in err:
            return False, "macOS denied access: System Settings › Privacy & Security › Automation › allow Terminal"
        return False, f"osascript: {one_line(err, 120)}"
    return True, (r.stdout or "").strip()


def tty_procs(tty: str) -> list[str]:
    try:
        out = subprocess.run(["ps", "-o", "args=", "-t", tty.replace("/dev/", "")],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return []
    return [ln.strip() for ln in out.splitlines() if ln.strip()]


def send_to_terminal(tty: str, text: str) -> tuple[bool, str]:
    """Types a command into a plain terminal and runs it (typed at the shell prompt, then Enter)."""
    dev = tty if tty.startswith("/dev/") else "/dev/" + tty
    procs = tty_procs(dev)
    if not procs:
        return False, f"{tty} is no longer open"
    if any("terminall.py" in a for a in procs):
        return False, "this is terminALL's own window — not sent"
    if any(os.path.basename(a.split()[0]).lstrip("-") == "claude" for a in procs):
        return False, "Claude is now running in this terminal — select its Claude row in the table"
    ok, res = _osa(SEND_SCRIPT, dev, text)
    if not ok:
        return False, res
    if res == "notfound":
        return False, f"{tty} was not found in a Terminal.app tab (iTerm and other terminals are not supported)"
    return True, "ran"


def create_terminal(path: str, mode: str = "terminal", title: str = "") -> tuple[bool, str]:
    """Opens a new Terminal.app window (starts claude in it when mode='claude'). Returns (ok, tty|error)."""
    ok, res = _osa(CREATE_SCRIPT, path, mode, title)
    if not ok:
        return False, res
    return (True, res.replace("/dev/", "")) if res.startswith("/dev/") else (False, f"unexpected response: {res}")


def focus_terminal(tty: str) -> tuple[bool, str]:
    ok, res = _osa(FOCUS_SCRIPT, "/dev/" + tty.replace("/dev/", ""))
    if ok and res == "notfound":
        return False, f"{tty} was not found in a Terminal.app tab"
    return ok, res


def spark_counts(times, now: float, n: int = 12, span: float = 1800) -> list[int]:
    b = [0] * n
    start = now - span
    for ts in times:
        if ts >= start:
            b[min(n - 1, int((ts - start) / span * n))] += 1
    return b


# ---------------------------------------------------------------- git diff
def git_status_entries(root: str, limit: int = 300) -> list[dict]:
    """Uncommitted changes: [{xy, path, old, adds, dels}] (path relative to the repo root)."""
    out = _git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all")
    parts = out.split("\0")
    res, i = [], 0
    while i < len(parts) and len(res) < limit:
        e = parts[i]
        if len(e) < 4:
            i += 1
            continue
        xy, path = e[:2], e[3:]
        old = None
        if xy[0] in "RC" and i + 1 < len(parts):
            old = parts[i + 1]
            i += 2
        else:
            i += 1
        res.append(dict(xy=xy, path=path, old=old, adds=None, dels=None))
    nums = {}
    for ln in _git(root, "diff", "HEAD", "--numstat", "-M").splitlines():
        f = ln.split("\t")
        if len(f) >= 3:
            nums[f[2].split(" => ")[-1].rstrip("}")] = (f[0], f[1])
    for r in res:
        a_d = nums.get(r["path"])
        if a_d:
            r["adds"], r["dels"] = a_d
        elif r["xy"] == "??":
            try:
                with open(os.path.join(root, r["path"]), "rb") as fh:
                    r["adds"], r["dels"] = str(fh.read(2_000_000).count(b"\n")), "0"
            except OSError:
                pass
    return res


def file_diff(root: str | None, rel: str, kind: str) -> str:
    """kind: dirty | untracked | committed"""
    if not root:
        return ""
    if kind == "untracked":
        return _git(root, "diff", "--no-color", "--no-index", "--", "/dev/null", rel)
    if kind == "committed":
        return _git(root, "log", "-1", "-p", "--no-color", "-M",
                    "--format=commit %h · %an · %ar%n    %s%n", "--", rel)
    return _git(root, "diff", "HEAD", "--no-color", "-M", "--", rel)


def git_ignored(root: str, rels: list[str]) -> set[str]:
    if not rels:
        return set()
    try:
        r = subprocess.run(["git", "-C", root, "check-ignore", "--stdin"], input="\n".join(rels),
                           capture_output=True, text=True, timeout=4, env=dict(os.environ, GIT_OPTIONAL_LOCKS="0"))
        return {ln.strip() for ln in r.stdout.splitlines() if ln.strip()}
    except Exception:
        return set()


def file_preview(path: str, max_lines: int = 400):
    """Line-numbered contents for files without a diff."""
    from rich.text import Text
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
    from rich.text import Text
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


def today_start() -> float:
    lt = time.localtime()
    return time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1))


# ---------------------------------------------------------------- --once output
def print_once(store: Store, as_json: bool, include_closed: bool):
    store.refresh()
    ss = store.snapshot(include_closed)
    now = time.time()
    if as_json:
        out = []
        for s in ss:
            c, o, t = s.totals()
            st, act = s.activity()
            out.append(dict(name=s.name, sid=s.sid, status=st, doing=act, tty=s.tty, cwd=s.cwd,
                            title=s.title, model=s.model, cost_usd_est=round(c, 4),
                            output_tokens=o, total_tokens=t, last_activity_ago=ago(s.last_ts, now),
                            subagents=len(s.agents)))
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return
    c5, o5 = store.window_totals(now - 5 * 3600)
    cd, od = store.window_totals(today_start())
    print(f"Last 5h: {fmt_tok(o5)} out tok ≈${c5:.2f}   Today: {fmt_tok(od)} ≈${cd:.2f}")
    for s in ss:
        c, o, t = s.totals()
        st, act = s.activity()
        up = ago(s.started, now) if s.live and s.started else "-"
        print(f"[{st:9}] {s.name:22} up {up:>8}  {s.tty:8} {s.model:18} {fmt_tok(o):>7} ≈${c:8.2f}  {ago(s.last_ts, now):>8}  {act}")
    print("\nTerminals (non-Claude):")
    for t in store.terms:
        state = f"▶ {t['cmd']} ({fmt_dur(t['run_sec'])})" if not t["idle"] else "○ idle"
        print(f"  {t['tty']:8} {one_line(t['label'], 22):22} {one_line(short_path(t['cwd']), 34):34} {state}  | {one_line(t['last'], 50)}")
    if not store.terms:
        print("  (no plain terminals open)")
    print("\nLive feed (last 15):")
    for kind, ts, s, obj in store.flow(now - 2 * 3600)[:15]:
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


# ---------------------------------------------------------------- TUI
def run_tui(store: Store, interval: float):
    build_app(store, interval).run()


def build_app(store: Store, interval: float):
    from rich.text import Text
    from textual.app import App, ComposeResult
    from textual.binding import Binding
    from textual.containers import Horizontal, Vertical, VerticalScroll
    from textual.widget import Widget
    from textual.widgets import DataTable, Footer, Input, Static
    from textual.suggester import SuggestFromList
    import shlex

    DASH_COMMANDS = ["/create terminal-session", "/create claude-session", "/focus", "/help"]
    HELP_TEXT = ("Commands:\n"
                 "/create terminal-session [folder] [--name name]  → new Terminal window\n"
                 "/create claude-session [folder] [--name name]  → starts claude in a new window\n"
                 "/focus  → brings the selected row's Terminal window to the front\n"
                 "/help  → this list\n"
                 "Without a folder, the selected row's folder is used.")

    class TextView(Widget):
        """Plain text area that repaints without triggering a layout pass."""
        DEFAULT_CSS = "TextView { height: 1fr; }"

        def __init__(self, **kw):
            super().__init__(**kw)
            self._t = Text("")

        def set(self, t):
            if t != self._t:
                self._t = t
                self.refresh()

        def render(self):
            return self._t

    STATUS_STYLE = {
        "working": ("bold #3fb950", "●"),
        "input?": ("bold #d29922", "◆"),
        "idle": ("#8b949e", "○"),
        "closed": ("#484f58", "·"),
    }
    SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
    BARS = "▁▂▃▄▅▆▇█"
    # tool -> (icon, verb, color, direction)  direction: out = session ━▶ target, in = target ━▶ session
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
    EXTRA = {  # kind -> (icon, color)
        "start": ("▶", "#7ee787"), "done": ("✓", "#3fb950"), "open": ("★", "#e3b341"),
        "close": ("■", "#6e7681"), "dash": ("✉", "#f778ba"), "enter": ("↵", "#f778ba"),
        "tstart": ("▶", "#e3b341"), "tdone": ("✓", "#56d4dd"), "topen": ("★", "#56d4dd"), "tclose": ("■", "#6e7681"),
        "tcmd": ("⌘", "#e3b341"),
    }

    from textual.screen import ModalScreen
    from textual.widgets import Markdown

    class ReplyScreen(ModalScreen):
        BINDINGS = [Binding("escape", "dismiss", "Close"), Binding("y", "dismiss", "Close"),
                    Binding("ctrl+c", "app.quit", "Quit", priority=True)]
        CSS = """
        ReplyScreen { align: center middle; background: #010409 70%; }
        #rbox { width: 92%; height: 92%; border: round #d2a8ff; background: #0d1117; border-title-color: #d2a8ff; }
        #rmd { padding: 0 2; background: #0d1117; }
        """

        def __init__(self, sid: str):
            super().__init__()
            self.sid = sid
            self.sig = None

        def compose(self) -> ComposeResult:
            with VerticalScroll(id="rbox"):
                yield Markdown("", id="rmd")
            yield Footer()

        def on_mount(self):
            self.reload(scroll_end=True)

        def reload(self, scroll_end=False):
            with store.lock:
                s = next((x for x in store.all_sessions() if x.sid == self.sid), None)
                turns = [list(t) for t in (s.main.turns if s and s.main else [])][-12:]
                name = s.name if s else "?"
                st = s.activity()[0] if s else ""
            sig = (len(turns), turns[-1][0] if turns else 0, len(turns[-1][2]) if turns else 0, st)
            if sig == self.sig:
                return
            self.sig = sig
            parts = []
            for ts, role, text in turns:
                hhmm = time.strftime("%H:%M", time.localtime(ts))
                if role == "user":
                    parts.append(f"---\n\n### 🧑 You · {hhmm}\n\n> " + text.replace("\n", "\n> "))
                else:
                    parts.append(f"### ◆ Claude · {hhmm}\n\n{text}")
            if st == "working":
                parts.append("*… Claude is working — the reply will appear here as it arrives*")
            box = self.query_one("#rbox")
            at_end = scroll_end or box.scroll_y >= box.max_scroll_y - 2
            self.query_one("#rmd", Markdown).update("\n\n".join(parts) or "*No replies in this session yet*")
            box.border_title = f"Replies · {name}  (last {len(turns)} messages · live)   Esc/y: close"
            if at_end:  # Markdown layout is async: scroll to the bottom shortly after
                self.set_timer(0.25, lambda: box.scroll_end(animate=False))
                self.set_timer(0.8, lambda: box.scroll_end(animate=False))

    from textual.widgets import Tree

    STATUS_BADGE = {   # kind -> (badge, color, description)
        "M": ("M", "#e3b341", "modified (uncommitted)"),
        "A": ("A", "#7ee787", "added (staged)"),
        "??": ("+", "#7ee787", "new file (untracked)"),
        "D": ("D", "#ff7b72", "deleted (uncommitted)"),
        "R": ("R", "#79c0ff", "renamed"),
        "✓": ("✓", "#8b949e", "committed — showing the last commit's change"),
        "·": ("·", "#6e7681", "not in a git repo — showing file contents"),
        "⊘": ("⊘", "#6e7681", "not tracked by git (ignored/excluded) — showing file contents"),
    }

    def _badge(xy: str) -> str:
        if xy == "??":
            return "??"
        for ch in xy:
            if ch in "MADR":
                return ch
        return "M"

    class DiffFileScreen(ModalScreen):
        BINDINGS = [Binding("escape", "dismiss", "Back"), Binding("y", "dismiss", "Back"),
                    Binding("ctrl+c", "app.quit", "Quit", priority=True)]
        CSS = """
        DiffFileScreen { align: center middle; background: #010409 70%; }
        #fbox { width: 96%; height: 96%; border: round #79c0ff; background: #0d1117; border-title-color: #79c0ff;
                border-subtitle-color: #8b949e; }
        #ftext { padding: 0 1; }
        """

        def __init__(self, title: str, subtitle: str, body):
            super().__init__()
            self._title, self._sub, self._body = title, subtitle, body

        def compose(self) -> ComposeResult:
            with VerticalScroll(id="fbox"):
                yield Static(self._body, id="ftext")
            yield Footer()

        def on_mount(self):
            box = self.query_one("#fbox")
            box.border_title = self._title
            box.border_subtitle = self._sub + "   ·   Esc/y: back to list"
            box.focus()

    class DiffScreen(ModalScreen):
        BINDINGS = [Binding("escape", "dismiss", "Close"), Binding("d", "dismiss", "Close"),
                    Binding("y", "open_full", "View changes"), Binding("t", "toggle_scope", "Scope: selected/all"),
                    Binding("ctrl+c", "app.quit", "Quit", priority=True)]
        CSS = """
        DiffScreen { align: center middle; background: #010409 70%; }
        #dbox { width: 96%; height: 94%; border: round #79c0ff; background: #0d1117; border-title-color: #79c0ff;
                border-subtitle-color: #8b949e; }
        #dtree { width: 42%; height: 1fr; background: #0d1117; border-right: solid #30363d; padding: 0 1; }
        #dprev { width: 58%; height: 1fr; }
        #dprevtxt { padding: 0 1; }
        Tree > .tree--cursor { background: #1f6feb 45%; }
        """

        def __init__(self, key: str | None, all_: bool = False):
            super().__init__()
            self.key = key
            self.all = all_
            self.cache: dict = {}
            self.want = None

        def compose(self) -> ComposeResult:
            with Vertical(id="dbox"):
                with Horizontal():
                    yield Tree("changes", id="dtree")
                    with VerticalScroll(id="dprev"):
                        yield Static(Text("Loading…", style="#6e7681"), id="dprevtxt")
            yield Footer()

        def on_mount(self):
            tr = self.query_one("#dtree", Tree)
            tr.show_root = False
            tr.guide_depth = 2
            tr.focus()
            self.action_reload()

        # ---- data
        def _scope(self):
            now = time.time()
            with store.lock:
                if self.all:
                    roots = set(store._repo_candidates().keys())
                    edits = [(ts, p, tool, s.name) for ts, p, tool, s in store.recent_edits(400)]
                    return "all open sessions", roots, edits
                key = self.key or ""
                if key.startswith("term:"):
                    t = next((x for x in store.terms if "term:" + x["tty"] == key), None)
                    if not t:
                        return "?", set(), []
                    r = git_root(t["cwd"], store._root_cache) if t["cwd"] else None
                    return f"⌨ {t['label']}", {r} if r else set(), []
                s = next((x for x in store.all_sessions() if x.sid == key), None)
                if not s:
                    return "?", set(), []
                dirs = {s.cwd} if s.cwd else set()
                for tr in s.transcripts:
                    dirs.update(d for d, ts in tr.dirs.items() if ts > now - 48 * 3600)
                edits = [(ts, p, tool, s.name) for ts, p, tool, ss in store.recent_edits(400) if ss.sid == s.sid]
                dirs.update(os.path.dirname(p) for _, p, _, _ in edits)
                roots = {r for r in (git_root(d, store._root_cache) for d in dirs if d) if r}
                return s.name, roots, edits

        def action_reload(self):
            self.cache.clear()
            self.query_one("#dbox").border_title = "Git changes · loading…"
            threading.Thread(target=self._load, daemon=True).start()

        def _load(self):
            label, roots, edits = self._scope()
            items = []   # dict(root, rel, abs, kind, badge, adds, dels, by)
            seen = set()
            for root in sorted(roots):
                for e in git_status_entries(root):
                    ab = os.path.join(root, e["path"])
                    seen.add(ab)
                    b = _badge(e["xy"])
                    items.append(dict(root=root, rel=e["path"], abs=ab, badge=b,
                                      kind="untracked" if b == "??" else "dirty",
                                      adds=e["adds"], dels=e["dels"], by="", old=e["old"]))
            edited_by = {}
            for ts, p, tool, who in sorted(edits):
                edited_by[p] = who
            for p, who in edited_by.items():
                if p in seen:
                    continue
                if p.startswith(("/private/tmp/claude-", "/tmp/claude-")):
                    continue
                root = git_root(os.path.dirname(p), store._root_cache)
                if root and not os.path.exists(p):
                    continue
                items.append(dict(root=root, rel=os.path.relpath(p, root) if root else p, abs=p,
                                  badge="✓" if root else "·", kind="committed" if root else "none",
                                  adds=None, dels=None, by=who, old=None))
                seen.add(p)
            for it in items:
                if it["abs"] in edited_by:
                    it["by"] = edited_by[it["abs"]]
            by_root: dict = {}
            for it in items:
                if it["kind"] == "committed":
                    by_root.setdefault(it["root"], []).append(it)
            for root, its in by_root.items():
                ign = git_ignored(root, [it["rel"] for it in its])
                for it in its:
                    if it["rel"] in ign:
                        it["badge"], it["kind"] = "⊘", "none"
            self.app.call_from_thread(self._fill, label, items)

        def _fill(self, label, items):
            tr = self.query_one("#dtree", Tree)
            tr.clear()
            groups: dict = {}
            for it in items:
                groups.setdefault(it["root"] or "", []).append(it)
            first = None
            n_dirty = sum(1 for it in items if it["kind"] in ("dirty", "untracked"))
            def dirty_count(r):
                return sum(1 for it in groups[r] if it["kind"] in ("dirty", "untracked"))
            for root in sorted(groups, key=lambda r: (r == "", -dirty_count(r), r)):
                its = groups[root]
                d = sum(1 for it in its if it["kind"] in ("dirty", "untracked"))
                rl = Text()
                if root:
                    rl.append(f"⎇ {os.path.basename(root)}", style="bold #79c0ff")
                    rl.append(f"  {d} uncommitted" if d else "  clean", style="#e3b341" if d else "#3fb950")
                    rest = len(its) - d
                    if rest:
                        rl.append(f" · {rest} committed edits", style="#6e7681")
                else:
                    rl.append("files outside git", style="bold #8b949e")
                rnode = tr.root.add(rl, expand=True)
                folders: dict = {}
                for it in sorted(its, key=lambda x: (os.path.dirname(x["rel"]), os.path.basename(x["rel"]))):
                    folder = os.path.dirname(it["rel"]) if root else short_path(os.path.dirname(it["rel"]))
                    fnode = folders.get(folder)
                    if fnode is None:
                        fl = Text(f"{folder or '.'}/", style="#8b949e")
                        fnode = folders[folder] = rnode.add(fl, expand=True)
                    bdg, col, _ = STATUS_BADGE.get(it["badge"], ("?", "#8b949e", ""))
                    lab = Text()
                    lab.append(f"{bdg:<2}", style=f"bold {col}")
                    lab.append(os.path.basename(it["rel"]), style="bold #e6edf3" if it["kind"] != "committed" else "#c9d1d9")
                    if it["adds"] is not None and it["adds"] != "-":
                        lab.append(f"  +{it['adds']}", style="#7ee787")
                        lab.append(f" −{it['dels']}", style="#ff7b72")
                    if it["by"]:
                        lab.append(f"  ● {it['by']}", style="#6e7681")
                    leaf = fnode.add_leaf(lab, data=it)
                    first = first or leaf
            if not items:
                tr.root.add_leaf(Text("No changed files in this scope  (t: all repos)", style="#6e7681"))
            box = self.query_one("#dbox")
            box.border_title = f"Git changes · {label} · {n_dirty} uncommitted · {len(items)} files"
            box.border_subtitle = ("↑/↓ move · ←/→ fold/unfold · y/Enter: view changes full screen · "
                                   f"t: {'selected only' if self.all else 'all'} · Esc: close")
            if first is not None:
                self.call_after_refresh(tr.move_cursor, first)
                self._preview(first.data)
            else:
                self.query_one("#dprevtxt", Static).update(Text(""))

        # ---- preview
        def _header(self, it) -> Text:
            bdg, col, desc = STATUS_BADGE.get(it["badge"], ("?", "#8b949e", ""))
            h = Text()
            h.append(f"{os.path.basename(it['rel'])}\n", style="bold #e6edf3")
            h.append(f"{short_path(it['abs'])}\n", style="#6e7681")
            h.append(f"{bdg} {desc}", style=f"bold {col}")
            if it["adds"] is not None and it["adds"] != "-":
                h.append(f"   +{it['adds']}", style="bold #7ee787"); h.append(f" −{it['dels']}", style="bold #ff7b72")
            if it["by"]:
                h.append(f"   ● edited by {it['by']}", style="#8b949e")
            if it.get("old"):
                h.append(f"\nold name: {it['old']}", style="#79c0ff")
            h.append("\n\n")
            return h

        def _body(self, it):
            k = it["abs"]
            if k not in self.cache:
                if it["kind"] == "none":
                    self.cache[k] = file_preview(it["abs"])
                else:
                    raw = file_diff(it["root"], it["rel"], it["kind"])
                    if not raw.strip() and it["kind"] == "committed":
                        b = Text("No change to this file found in recent commits — current contents:\n\n", style="#8b949e")
                        b.append_text(file_preview(it["abs"]))
                        self.cache[k] = b
                    else:
                        self.cache[k] = diff_to_text(raw)
            return self.cache[k]

        def _preview(self, it):
            self.want = it["abs"]

            def work():
                body = self._body(it)
                if self.want == it["abs"]:
                    t = self._header(it)
                    t.append_text(body)
                    self.app.call_from_thread(self._show, it["abs"], t)

            threading.Thread(target=work, daemon=True).start()

        def _show(self, key, t):
            if self.want == key:
                self.query_one("#dprevtxt", Static).update(t)
                self.query_one("#dprev").scroll_home(animate=False)

        def on_tree_node_highlighted(self, event):
            if event.node.data:
                self._preview(event.node.data)

        def on_tree_node_selected(self, event):
            if event.node.data:
                self.action_open_full()

        def action_open_full(self):
            node = self.query_one("#dtree", Tree).cursor_node
            while node is not None and not node.data and node.children:
                node = node.children[0]     # on a folder/repo node: use its first file
            if not node or not node.data:
                return
            it = node.data
            body = self._body(it)
            t = self._header(it)
            t.append_text(body)
            bdg, col, desc = STATUS_BADGE.get(it["badge"], ("?", "#8b949e", ""))
            title = f"{bdg} {it['rel']}" + (f"  ·  ⎇ {os.path.basename(it['root'])}" if it["root"] else "")
            sub = desc + (f"  ·  +{it['adds']} −{it['dels']}" if it["adds"] not in (None, "-") else "")
            self.app.push_screen(DiffFileScreen(title, sub, t))

        def action_toggle_scope(self):
            self.all = not self.all
            self.action_reload()

    class Dash(App):
        TITLE = "terminALL"
        CSS = """
        Screen { background: #0d1117; }
        #bar { height: 3; padding: 0 1; background: #161b22; color: #c9d1d9; border-bottom: solid #30363d; }
        #sessions { height: auto; max-height: 45%; min-height: 6; border: round #30363d; border-title-color: #d2a8ff; }
        #sessions:focus { border: round #8b949e; }
        #bottom { height: 1fr; }
        #left { width: 1fr; }
        #detailbox { height: 40%; border: round #30363d; border-title-color: #d2a8ff; }
        #flow { height: 1fr; border: round #30363d; border-title-color: #d2a8ff; padding: 0 1; }
        #detail { padding: 0 1; }
        #right { width: 1fr; }
        #files { height: 1fr; border: round #30363d; border-title-color: #d2a8ff; }
        #commits { height: 1fr; border: round #30363d; border-title-color: #d2a8ff; }
        #cmdrow { height: 3; }
        #cmd { width: 3fr; height: 3; background: #0d1117; border: round #30363d; border-title-color: #d2a8ff; }
        #gcmd { width: 2fr; height: 3; background: #0d1117; border: round #30363d; border-title-color: #56d4dd; }
        #cmd:focus { border: round #d2a8ff; }
        #gcmd:focus { border: round #56d4dd; }
        DataTable { background: #0d1117; }
        DataTable > .datatable--cursor { background: #1f6feb 40%; }
        DataTable > .datatable--header { background: #161b22; color: #8b949e; text-style: bold; }
        """
        BINDINGS = [
            Binding("ctrl+c", "quit", "Quit", priority=True),
            Binding("i", "focus_cmd", "Write"),
            Binding("y", "show_reply", "Replies"),
            Binding("d", "show_diff", "Git diff"),
            Binding("t", "toggle_files", "Files: selected/all"),
            Binding("f", "toggle_flow", "Feed: selected/all"),
            Binding("a", "toggle_closed", "Closed"),
            Binding("slash", "focus_gcmd", "Command (/)"),
            Binding("escape", "blur_cmd", "Back to table", show=False),
        ]

        def __init__(self):
            super().__init__()
            self.include_closed = False
            self.selected: str | None = None
            self.tick = 0
            self.busy = False
            self.row_keys: list[str] = []
            self.busy_keys: list[str] = []
            self.confirm: tuple[str, str, float] | None = None   # (sid, text, time)
            self.armed: dict | None = None      # after the 1st Enter the text waits in the session; the 2nd Enter submits it
            self.files_all = True     # t: recently edited files — all / selected only
            self.flow_all = True      # f: live feed — all / selected only
            self.flow_cache: list = []
            self.flow_anim = False
            self._cell_cache: dict = {}
            self.term_armed: dict | None = None  # terminal: 1st Enter confirms, 2nd Enter runs
            self.pending_tty: tuple[str, float] | None = None   # select the newly opened window

        def compose(self) -> ComposeResult:
            yield TextView(id="bar")
            yield DataTable(id="sessions", cursor_type="row", zebra_stripes=False)
            with Horizontal(id="bottom"):
                with Vertical(id="left"):
                    with VerticalScroll(id="detailbox"):
                        yield Static(id="detail")
                    yield TextView(id="flow")
                with Vertical(id="right"):
                    yield DataTable(id="files", cursor_type="none")
                    yield DataTable(id="commits", cursor_type="none")
            with Horizontal(id="cmdrow"):
                yield Input(id="cmd", placeholder="Message/command for the selected row — Enter, then Enter on an empty field")
                yield Input(id="gcmd", placeholder="/create terminal-session · /help",
                            suggester=SuggestFromList(DASH_COMMANDS, case_sensitive=False), select_on_focus=False)
            yield Footer()

        def on_mount(self):
            st = self.query_one("#sessions", DataTable)
            st.border_title = "Sessions"
            widths = {"dot": 1, "kind": 8, "name": 18, "tty": 5, "status": 18, "up": 9, "spark": 12, "doing": 70, "model": 11}
            for label, key in [("", "dot"), ("Type", "kind"), ("Session", "name"), ("Status", "status"), ("Uptime", "up"),
                               ("Activity 30m", "spark"), ("Last 5h $", "c5"),
                               ("Total ≈$", "cost"), ("Out tok", "out"), ("Last act.", "last"),
                               ("Doing", "doing"), ("Window", "tty"), ("Model", "model")]:
                st.add_column(label, key=key, width=widths.get(key))
            ft = self.query_one("#files", DataTable)
            ft.border_title = "Recently edited files"
            for label, key in [("When", "t"), ("Action", "op"), ("File", "f"), ("Session", "s"), ("Folder", "d")]:
                ft.add_column(label, key=key)
            ct = self.query_one("#commits", DataTable)
            ct.border_title = "Recent commits  ✦ Claude  ↑ not pushed"
            for label, key in [("When", "t"), ("Repo", "r"), ("Message", "m"), ("Commit", "h"), ("Session", "s")]:
                ct.add_column(label, key=key)
            self.query_one("#detailbox").border_title = "Details"
            self.query_one("#gcmd", Input).border_title = "Command  (/)"
            self.query_one("#flow").border_title = "Live feed"
            self.query_one("#bar", TextView).set(Text(" Loading… (the first scan can take a few seconds)", style="#8b949e"))
            self.refresh_data()
            self.set_interval(interval, self.refresh_data)
            self.set_interval(0.16, self.animate)

        def refresh_data(self):
            if self.busy:
                return
            self.busy = True
            threading.Thread(target=self._bg, daemon=True).start()

        def _bg(self):
            try:
                store.refresh()
            finally:
                self.busy = False
            self.call_from_thread(self.render_all)
            self.call_from_thread(self._refresh_modal)

        def _refresh_modal(self):
            if isinstance(self.screen, ReplyScreen):
                self.screen.reload()

        def animate(self):
            self.tick += 1
            # the feed repaints only while a spinner/highlight is visible, ~3 times a second
            if self.flow_anim and self.tick % 2 == 0:
                self.render_flow()
            if not self.busy_keys or self.tick % 2:
                return
            st = self.query_one("#sessions", DataTable)
            dot = Text(SPIN[(self.tick // 2) % len(SPIN)], style=STATUS_STYLE["working"][0])
            for k in self.busy_keys:
                try:
                    st.update_cell(k, "dot", dot)
                except Exception:
                    pass

        def render_all(self):
            with store.lock:
                self.render_bar()
                self.render_sessions()
                self.render_files()
                self.render_commits()
                self.render_detail()
                now = time.time()
                self.flow_cache = store.flow(now - 3 * 3600, None if self.flow_all else self.selected)
                self.update_cmd_title()
            self.render_flow()

        # ------------------------------------------------ live feed
        def _flow_line(self, item, now: float, width: int) -> Text:
            kind, ts, s, obj = item
            age = now - ts
            compact = width < 76
            nw = 10 if compact else 14
            left = Text(no_wrap=True)
            sel = s is not None and s.sid == self.selected
            left.append("▌" if sel else " ", style=s.color if s else "#30363d")
            left.append(time.strftime("%H:%M " if compact else "%H:%M:%S ", time.localtime(ts)),
                        style="#8b949e" if age < 60 else "#484f58")
            suffix = Text(no_wrap=True)

            def who(name, color, agent=False):
                if agent:
                    left.append("⤷", style="#6e7681")
                w_ = nw - 1 if agent else nw
                left.append(one_line(name, w_).ljust(w_), style=f"bold {color}")
                left.append(" ")

            if kind == "ev":
                e = obj
                if e.kind == "prompt":
                    if e.agent:
                        who(s.name, s.color, agent=True)
                        left.append("⤷ " if compact else "⤷ task ", style="bold #d2a8ff"); left.append("◀━ ", style="#d2a8ff")
                    else:
                        who("you", "#c9d1d9")
                        left.append("✉ " if compact else "✉ message ", style="bold #f778ba"); left.append("━▶ ", style="#f778ba")
                        left.append(s.name + " ", style=f"bold {s.color}")
                    left.append(f"“{e.text}”", style="#c9d1d9")
                else:
                    icon, verb, col, direction = OPS.get(e.tool, ("•", e.tool, "#8b949e", "out"))
                    who(s.name, s.color, agent=e.agent)
                    left.append(f"{icon} " if compact else f"{icon} {verb} ", style=f"bold {col}")
                    left.append("━▶ " if direction == "out" else "◀━ ", style=col)
                    if e.path:
                        left.append(os.path.basename(e.path), style="bold #e6edf3")
                        folder = os.path.dirname(e.path)
                        if folder.rstrip("/") != (s.cwd or "").rstrip("/") and not compact:
                            left.append(f"  {short_path(folder, s.cwd)}", style="#484f58")
                    else:
                        left.append(e.text, style="#c9d1d9")
                    if e.error:
                        suffix.append(" ✗ error", style="bold #ff7b72")
                    elif e.done:
                        dd = e.done - e.ts
                        suffix.append(f" ✓ {fmt_dur(dd)}" if dd >= 1 else " ✓", style="#3fb950")
                    elif s.live and age < 3600:
                        suffix.append(f" {SPIN[self.tick % len(SPIN)]} {fmt_dur(age)}", style="bold #e3b341")
            elif kind == "commit":
                c = obj
                who(c["owner"] or c["repo"], s.color if s else "#79c0ff")
                left.append("⎇ " if compact else "⎇ commit ", style="bold #ffa657"); left.append("━▶ ", style="#ffa657")
                left.append(f"{c['repo']} ", style="bold #79c0ff"); left.append(f"{c['hash'][:7]} ", style="#d29922")
                left.append(c["subject"], style="#c9d1d9")
                if c["unpushed"]:
                    suffix.append(" ↑ not pushed", style="#f0883e")
            else:
                x = obj
                icon, col = EXTRA.get(x["kind"], ("•", "#8b949e"))
                if x["kind"] in ("dash", "enter", "tcmd"):
                    who("terminALL", "#f778ba")
                    left.append(f"{icon} {'typed' if x['kind'] == 'dash' else 'run'} ", style=f"bold {col}")
                    left.append("━▶ ", style=col)
                    left.append(x["name"] + " ", style=f"bold {x.get('color') or '#c9d1d9'}")
                    if x["text"]:
                        left.append(f"“{x['text']}”", style="#c9d1d9")
                else:
                    who(x["name"], x.get("color") or "#c9d1d9")
                    left.append(f"{icon} {x['text']}", style=f"bold {col}")
            room = max(10, width - suffix.cell_len)
            left.truncate(room, overflow="ellipsis", pad=True)
            left.append_text(suffix)
            if age < 2.5:
                left.stylize("on #1b2f23")
            elif age < 6:
                left.stylize("on #141f19")
            return left

        def render_flow(self):
            box = self.query_one("#flow", TextView)
            w, h = box.content_size.width, box.content_size.height
            if w <= 0 or h <= 0:
                return
            now = time.time()
            shown = self.flow_cache[:h]
            self.flow_anim = any(now - it[1] < 6 or (it[0] == "ev" and it[3].kind == "tool" and not it[3].done
                                                     and it[2].live and now - it[1] < 3600) for it in shown)
            lines = [self._flow_line(it, now, w) for it in shown]
            if not lines:
                lines = [Text("  Nothing in the feed yet — activity appears here as sessions work" if self.flow_all else
                              "  No activity on the selected row in the last 3 hours  (f: show all)", style="#484f58")]
            out = Text("\n").join(lines)
            box.set(out)
            recent = sum(1 for it in self.flow_cache if now - it[1] < 60)
            scope = "all" if self.flow_all else "selected only"
            box.border_title = f"Live feed · {scope}  ⚡ last 1m: {recent}"
            box.border_subtitle = f"f: {'selected only' if self.flow_all else 'all'} · ✎ edit ◉ read ⌘ cmd ⤷ agent ✉ message ⎇ commit"

        def action_show_diff(self):
            self.push_screen(DiffScreen(self.selected))

        def action_show_reply(self):
            if self.selected and self.selected.startswith("term:"):
                self.notify("Terminals have no replies view — the screen is in the Details panel", timeout=4)
                return
            if self.selected:
                self.push_screen(ReplyScreen(self.selected))

        def action_toggle_files(self):
            self.files_all = not self.files_all
            self.notify("Recently edited files: " + ("all" if self.files_all else "selected session only"), timeout=2)
            with store.lock:
                self.render_files()

        def action_toggle_flow(self):
            self.flow_all = not self.flow_all
            self.notify("Live feed: " + ("all" if self.flow_all else "selected session only"), timeout=2)
            with store.lock:
                self.flow_cache = store.flow(time.time() - 3 * 3600, None if self.flow_all else self.selected)
            self.render_flow()

        def render_bar(self):
            now = time.time()
            ss = store.all_sessions()
            live = [s for s in ss if s.live]
            working = sum(1 for s in live if s.status == "busy")
            c5, o5 = store.window_totals(now - 5 * 3600)
            cd, od = store.window_totals(today_start())
            t = Text()
            t.append(" ◆ terminALL  ", style="bold #d2a8ff")
            t.append(f"{len(live)} open", style="bold #c9d1d9")
            t.append(" · ", style="#484f58")
            t.append(f"{working} working", style="bold #3fb950" if working else "#8b949e")
            t.append("   │   ", style="#30363d")
            t.append("Last 5h ", style="#8b949e")
            t.append(f"{fmt_tok(o5)} out", style="bold #79c0ff")
            t.append(f" ≈${c5:,.2f}", style="#e3b341")
            t.append("   │   ", style="#30363d")
            t.append("Today ", style="#8b949e")
            t.append(f"{fmt_tok(od)} out", style="bold #79c0ff")
            t.append(f" ≈${cd:,.2f}", style="#e3b341")
            t.append("   │   ", style="#30363d")
            t.append(time.strftime("%H:%M:%S"), style="#8b949e")
            t.append("\n $ values are API-equivalent estimates — no extra charge on a Max plan",
                     style="italic #484f58")
            self.query_one("#bar", TextView).set(t)

        def _row(self, s: Session, now: float, c5since: float):
            st, act = s.activity()
            style, dot = STATUS_STYLE.get(st, ("", "?"))
            if st == "working":
                dot = SPIN[self.tick % len(SPIN)]
            c, o, _ = s.totals()
            c5, _, _ = s.totals(c5since)
            name = Text(one_line(s.name, 18), style=f"bold {s.color}" if s.live else "#6e7681")
            return {
                "dot": Text(dot, style=style),
                "kind": Text("Claude", style="bold #d2a8ff" if s.live else "#6e7681"),
                "name": name,
                "status": Text.assemble((st, style), (f" {ago(s.status_since, now)}" if s.status_since else "", "#6e7681")),
                "up": Text(ago(s.started, now) if s.live and s.started else "-", justify="right", style="#c9d1d9"),
                "spark": self._spark(s, now),
                "c5": Text(f"${c5:,.2f}" if c5 else "-", justify="right", style="bold #e3b341" if c5 else "#6e7681"),
                "cost": Text(f"${c:,.2f}", justify="right", style="#d29922"),
                "out": Text(fmt_tok(o), justify="right", style="#79c0ff"),
                "last": Text(ago(s.last_ts, now), justify="right", style="#8b949e"),
                "doing": Text(one_line(act, 70), style="#c9d1d9" if s.live else "#6e7681"),
                "tty": Text(s.tty.replace("ttys", "s") if s.tty != "-" else "-", style="#8b949e"),
                "model": Text((s.model or "-").replace("claude-", ""), style="#a5d6ff"),
            }

        def _spark(self, s: Session, now: float) -> Text:
            b = s.spark(now)
            mx = max(b) or 1
            t = Text()
            for i, v in enumerate(b):
                if v == 0:
                    t.append("·", style="#30363d")
                else:
                    t.append(BARS[min(len(BARS) - 1, int(v / mx * (len(BARS) - 1)))],
                             style=f"bold {s.color}" if i >= len(b) - 2 else s.color)
            return t

        def render_sessions(self):
            st = self.query_one("#sessions", DataTable)
            now = time.time()
            ss = store.snapshot(self.include_closed)
            since = now - 5 * 3600
            # order: open Claude sessions, terminals, then (optionally) closed Claude sessions
            rows = [(s.sid, self._row(s, now, since)) for s in ss if s.live]
            rows += [("term:" + t["tty"], self._term_row(t, now)) for t in store.terms]
            rows += [(s.sid, self._row(s, now, since)) for s in ss if not s.live]
            keys = [k for k, _ in rows]
            self.busy_keys = [s.sid for s in ss if s.live and s.status == "busy"]
            if keys == self.row_keys:
                cache = self._cell_cache
                for k, r in rows:
                    for col, val in r.items():
                        if col == "dot" and k in self.busy_keys:
                            continue   # animate() drives the spinner
                        if cache.get((k, col)) != val:
                            cache[(k, col)] = val
                            st.update_cell(k, col, val)
            else:
                st.clear()
                self._cell_cache = {}
                for k, r in rows:
                    st.add_row(*r.values(), key=k)
                self.row_keys = keys
                if self.selected in keys:
                    st.move_cursor(row=keys.index(self.selected))
                elif keys:
                    self.selected = keys[0]
            if self.pending_tty:   # select the window opened by /create once it shows up
                tty, t0 = self.pending_tty
                hit = next((k for k in keys if k == "term:" + tty), None) or \
                      next((s.sid for s in ss if s.live and s.tty == tty), None)
                if hit:
                    self.selected = hit
                    st.move_cursor(row=keys.index(hit))
                    self.pending_tty = None
                elif now - t0 > 30:
                    self.pending_tty = None
            n_claude = sum(1 for s in ss if s.live)
            n_term = len(store.terms)
            st.border_title = (f"Sessions · {n_claude} Claude · {n_term} Terminal"
                               + ("  · incl. closed" if self.include_closed else ""))

        def render_commits(self):
            ct = self.query_one("#commits", DataTable)
            now = time.time()
            sig = (tuple(c["hash"] for c in store.commits), tuple(c["unpushed"] for c in store.commits), int(now / 30))
            if sig == getattr(self, "_commits_sig", None):
                return
            self._commits_sig = sig
            ct.clear()
            for c in store.commits:
                fresh = now - c["ts"] < 1800
                h = Text()
                h.append("↑" if c["unpushed"] else " ", style="bold #f0883e")
                h.append(c["hash"][:7], style="#d29922")
                m = Text()
                if c["claude"]:
                    m.append("✦ ", style="#d2a8ff")
                m.append(one_line(c["subject"], 52), style="bold #c9d1d9" if fresh else "#c9d1d9")
                for tg in c["tags"]:
                    m.append(f"  {tg}", style="bold #3fb950")
                ct.add_row(
                    Text(ago(c["ts"], now), style="bold #3fb950" if fresh else "#8b949e"),
                    Text(one_line(c["repo"], 16), style="#79c0ff"),
                    m, h,
                    Text(one_line(c["owner"] or "-", 16), style="#8b949e"),
                )
            if not store.commits:
                ct.add_row(Text("-", style="#6e7681"), Text("no commits in the last 7 days", style="#6e7681"), "", "", "")

        def render_files(self):
            ft = self.query_one("#files", DataTable)
            now = time.time()
            if self.files_all:
                rows = store.recent_edits(60, include_closed=True)
            else:
                rows = [r for r in store.recent_edits(1000, include_closed=True) if r[3].sid == self.selected][:60]
            newest = rows[0][0] if rows else 0
            sig = (tuple((r[0], r[1], r[2], r[3].sid) for r in rows), int(now / (5 if now - newest < 300 else 30)),
                   self.selected, self.files_all)
            if sig == getattr(self, "_files_sig", None):
                return
            self._files_sig = sig
            ft.clear()
            for ts, p, tool, s in rows:
                fresh = now - ts < 120
                folder = os.path.dirname(p)
                rel = short_path(folder, s.cwd) if folder != s.cwd.rstrip("/") else "."
                parts = rel.split("/")
                if len(parts) > 3:
                    rel = "…/" + "/".join(parts[-3:])
                # each row in its session's color; the selected session's rows marked with ▌
                tcol = {"Write": "#7ee787", "Edit": "#e3b341", "MultiEdit": "#e3b341",
                        "NotebookEdit": "#e3b341"}.get(tool, "#8b949e")
                is_sel = s.sid == self.selected
                tm = Text("▌ " if is_sel else "  ", style=s.color)
                tm.append(ago(ts, now), style="bold #7ee787" if fresh else "#c9d1d9")
                cells = (tm, Text(tool, style=f"bold {tcol}"),
                         Text(one_line(os.path.basename(p), 30), style=f"bold {s.color}"),
                         Text(one_line(s.name, 16), style=s.color), Text(one_line(rel, 30), style="#8b949e"))
                ft.add_row(*cells)
            if not rows:
                sel = self._term(self.selected)
                msg = ("the selected row is a terminal — no file records" if sel else "this session hasn't edited any files yet") \
                    if not self.files_all else "no files edited in the last 24 hours"
                ft.add_row(Text(""), Text(""), Text(msg, style="#6e7681"), Text(""), Text(""))
            sel_s = next((x for x in store.all_sessions() if x.sid == self.selected), None)
            if self.files_all:
                ft.border_title = "Recently edited files  ·  all"
            else:
                ft.border_title = "Recently edited files  ·  only " + (sel_s.name if sel_s else "selected")
            ft.border_subtitle = f"t: {'selected only' if self.files_all else 'all'} · d: git diff"

        def render_detail(self):
            box = self.query_one("#detail", Static)
            if self.selected and self.selected.startswith("term:"):
                self.query_one("#detailbox").border_title = "Details · terminal"
                self.render_term_detail(box)
                return
            self.query_one("#detailbox").border_title = "Details · Claude"
            s = next((x for x in store.all_sessions() if x.sid == self.selected), None)
            if not s:
                box.update(Text("Select a session (↑/↓)", style="#6e7681"))
                return
            now = time.time()
            c, o, tot = s.totals()
            st, act = s.activity()
            t = Text()
            t.append(f"{s.title or s.name}\n", style=f"bold {s.color}")
            t.append("Now: ", style="bold #8b949e")
            t.append(act + "\n", style=STATUS_STYLE.get(st, ("#c9d1d9",))[0] or "#c9d1d9")
            t.append(f"{s.name}", style="bold")
            t.append(f"  ·  {short_path(s.cwd)}\n", style="#8b949e")
            t.append("Status: ", style="#8b949e"); t.append(f"{st}", style=STATUS_STYLE.get(st, ("",))[0])
            t.append(f"   Window: {s.tty}   PID: {s.pid or '-'}   Agents: {len(s.agents)}\n", style="#8b949e")
            t.append("Model: ", style="#8b949e"); t.append(f"{s.model or '-'}\n", style="#a5d6ff")
            t.append("Total (all history): ", style="#8b949e")
            t.append(f"{fmt_tok(o)} out · {fmt_tok(tot)} tok", style="#79c0ff")
            t.append(f" · ≈${c:,.2f}\n", style="#e3b341")
            if s.started:
                sc, so, _ = s.totals(s.started)
                t.append("Since this window opened: ", style="#8b949e")
                t.append(f"{fmt_tok(so)} out", style="#79c0ff")
                t.append(f" · ≈${sc:,.2f}\n", style="#e3b341")
            c5, o5, _ = s.totals(now - 5 * 3600)
            t.append("Last 5h: ", style="#8b949e")
            t.append(f"{fmt_tok(o5)} out", style="#79c0ff")
            t.append(f" · ≈${c5:,.2f}\n", style="#e3b341")
            if s.started:
                t.append(f"Window opened: {time.strftime('%d.%m %H:%M', time.localtime(s.started))} ({ago(s.started, now)} ago)\n",
                         style="#8b949e")
            if s.main and s.main.last_prompt:
                t.append("\nLast prompt\n", style="bold #8b949e")
                t.append(one_line(s.main.last_prompt, 400) + "\n", style="#c9d1d9")
            reply = next((x for x in reversed(s.main.turns) if x[1] == "assistant"), None) if s.main else None
            if reply:
                t.append(f"\nLast reply · {ago(reply[0], now)} ago", style="bold #8b949e")
                t.append("   (y: see all)\n", style="#484f58")
                t.append(one_line(reply[2], 600) + "\n", style="#c9d1d9")
            if t != getattr(self, "_detail_last", None):
                self._detail_last = t
                box.update(t)

        def on_data_table_row_highlighted(self, event):
            if event.data_table.id == "sessions" and event.row_key is not None:
                self.selected = event.row_key.value
                with store.lock:
                    self.render_detail()
                    self.update_cmd_title()
                    self.render_files()

        def _term(self, key):
            if not key or not key.startswith("term:"):
                return None
            return next((t for t in store.terms if "term:" + t["tty"] == key), None)

        # ------------------------------------------------ terminal row
        def _term_row(self, t: dict, now: float) -> dict:
            fresh = t.get("changed") and now - t["changed"] < 4
            if t["idle"]:
                dot, dstyle, state = "○", "#6e7681", "idle"
            else:
                dot, dstyle, state = "▶", "bold #e3b341", "running"
            if fresh:
                dot, dstyle = "●", "bold #7ee787"
            b = spark_counts(t.get("changes", []), now)
            mx = max(b) or 1
            sp = Text()
            for i, v in enumerate(b):
                if v == 0:
                    sp.append("·", style="#30363d")
                else:
                    sp.append(BARS[min(len(BARS) - 1, int(v / mx * (len(BARS) - 1)))],
                              style="bold #56d4dd" if i >= len(b) - 2 else "#56d4dd")
            if t["idle"]:
                doing = Text(f"$ {t['last_cmd']}" if t.get("last_cmd") else "waiting for a command", style="#6e7681")
            else:
                doing = Text(t["cmd"] or "?", style="#e6edf3")
                if t["last"]:
                    doing.append(f"  › {t['last']}", style="#7ee787" if fresh else "#6e7681")
            dash = Text("-", justify="right", style="#30363d")
            return {
                "dot": Text(dot, style=dstyle),
                "kind": Text("Terminal", style="bold #56d4dd"),
                "name": Text(one_line(t["label"], 18), style="bold #56d4dd"),
                "status": Text.assemble((state, "bold #e3b341" if not t["idle"] else "#8b949e"),
                                        (f" {fmt_dur(t['run_sec'])}" if not t["idle"] else "", "#6e7681")),
                "up": Text(fmt_dur(t["open_sec"]) if t["open_sec"] else "-", justify="right", style="#c9d1d9"),
                "spark": sp,
                "c5": dash, "cost": dash, "out": dash,
                "last": Text(ago(t["changed"], now) if t.get("changed") else "-", justify="right",
                             style="bold #7ee787" if fresh else "#8b949e"),
                "doing": doing,
                "tty": Text(t["tty"].replace("ttys", "s"), style="#8b949e"),
                "model": Text("-", style="#30363d"),
            }

        def render_term_detail(self, box):
            t = self._term(self.selected)
            now = time.time()
            if not t:
                box.update(Text("Terminal closed", style="#6e7681"))
                return
            d = Text()
            d.append(f"⌨ {t['label']}\n", style="bold #56d4dd")
            d.append("Now: ", style="bold #8b949e")
            if t["idle"]:
                d.append("idle (waiting for a command)\n", style="#8b949e")
            else:
                d.append(f"{t['cmd']}", style="bold #e3b341")
                d.append(f"  · running for {fmt_dur(t['run_sec'])}\n", style="#8b949e")
            if t["screen"]:
                for ln in t["screen"][-14:]:
                    d.append("│ ", style="#30363d"); d.append(ln[:160] + "\n", style="#c9d1d9")
            elif not t["known"]:
                d.append("(screen contents can only be read from Terminal.app windows)\n", style="#6e7681")
            cw = short_path(t["cwd"])
            d.append(f"Folder: {'…/' + '/'.join(cw.split('/')[-3:]) if cw.count('/') > 3 else cw or '-'}\n", style="#8b949e")
            if t.get("last_cmd") and t["idle"]:
                d.append("Last command: ", style="#8b949e"); d.append(t["last_cmd"] + "\n", style="#c9d1d9")
            d.append(f"Window: {t['tty']}", style="#8b949e")
            if t["window"]:
                d.append(f"  ·  {t['window']}", style="#6e7681")
            d.append(f"\nUptime: {fmt_dur(t['open_sec'])}   Last output: {ago(t['changed'], now) + ' ago' if t.get('changed') else '-'}\n",
                     style="#8b949e")
            d.append("\ni: write a command → Enter confirms, Enter on an empty field runs it", style="italic #484f58")
            if d != getattr(self, "_detail_last", None):
                self._detail_last = d
                box.update(d)

        def on_data_table_row_selected(self, event):
            if event.data_table.id == "sessions":
                self.action_focus_cmd()

        def _target(self):
            with store.lock:
                return next((x for x in store.all_sessions() if x.sid == self.selected), None)

        def update_cmd_title(self):
            inp = self.query_one("#cmd", Input)
            t = self._term(self.selected)
            if t:
                a = self.term_armed
                if a and a["key"] == self.selected:
                    inp.border_title = (f"⌘ “{one_line(a['text'], 40)}” → ⌨ {t['label']}: press Enter on an empty field to RUN"
                                        "  ·  typing new text replaces it  ·  Esc: cancel")
                else:
                    extra = f"  ·  {one_line(t['cmd'], 24)} is running: the text goes to it" if not t["idle"] else ""
                    inp.border_title = f"Message  → ⌨ {t['label']}  ({t['tty']})   Enter: confirm · 2nd Enter: run{extra}"
                return
            s = next((x for x in store.all_sessions() if x.sid == self.selected), None)
            if not s:
                inp.border_title = "Message  (select a session)"
            elif not s.live:
                inp.border_title = f"Message  → {s.name}  (closed — can't send)"
            elif self.armed and self.armed["sid"] == s.sid:
                inp.border_title = (f"↵ Text is waiting in {s.name}'s input box — press Enter on an empty field to SUBMIT"
                                    "  ·  type to append  ·  Esc: cancel")
            else:
                inp.border_title = f"Message  → {s.name}  ({s.tty})   Enter: type into session · 2nd Enter: submit · Esc: back"

        def action_focus_cmd(self):
            self.update_cmd_title()
            self.query_one("#cmd", Input).focus()

        def action_focus_gcmd(self):
            g = self.query_one("#gcmd", Input)
            g.focus()
            if not g.value:
                g.value = "/"
                g.cursor_position = 1

        def action_blur_cmd(self):
            self.confirm = None
            if self.term_armed:
                self.notify("Terminal command cancelled (not run).", timeout=4)
                self.term_armed = None
                with store.lock:
                    self.update_cmd_title()
            if self.armed:
                self.notify(f"Cancelled. Note: the text is still in {self.armed['name']}'s input box "
                            "(you can delete or edit it there).", severity="warning", timeout=6)
                self.armed = None
                with store.lock:
                    self.update_cmd_title()
            self.query_one("#sessions", DataTable).focus()

        def _run_armed(self, s):
            """Step 2: verify on screen that the text waits on the input line, then send a single Enter."""
            a = self.armed
            if time.time() - a["ts"] > 120:
                self.armed = None
                self.update_cmd_title()
                self.notify("The pending text is older than 2 minutes — Enter not sent, for safety. "
                            "Submit it from the terminal or type it again.", severity="warning", timeout=7)
                return
            if not s or s.sid != a["sid"]:
                self.notify("The selected session changed — select that session first to submit", severity="warning")
                return
            if not s.live:
                self.notify("Session closed", severity="error"); self.armed = None
                return
            st, act = s.activity()
            if st == "input?":
                self.notify(f"{s.name} is showing a prompt ({act}). Enter would pick an option there — "
                            "not sent. Answer it in the terminal.", severity="error", timeout=8)
                return
            if s.main and any(e.kind == "prompt" and not e.agent and e.ts >= a["ts"] - 1 for e in s.main.events[-20:]):
                self.notify(f"{s.name}: the message has already run", timeout=4)
                self.armed = None
                self.update_cmd_title()
                return
            tty, name, sid, color, text = s.tty, s.name, s.sid, s.color, a.get("text", "")
            self.armed = None
            self.update_cmd_title()

            def work():
                ready, why = text_waiting_in_input(tty, text)
                if not ready:
                    self.call_from_thread(self.notify, f"{name}: Enter not sent — {why}.",
                                          severity="warning", timeout=7)
                    return
                ok, msg = send_to_tty(tty, "")
                if ok:
                    store.add_flow(time.time(), sid, name, "enter", "", color)
                    msg = f"↵ {name}: submitted"
                self.call_from_thread(self.notify, msg, severity="information" if ok else "error",
                                      timeout=4 if ok else 8)
                self.call_from_thread(self.refresh_data)

            threading.Thread(target=work, daemon=True).start()

        # ------------------------------------------------ terminal command (two steps)
        def _submit_terminal(self, event, text: str):
            key = self.selected
            with store.lock:
                t = self._term(key)
            if not text:
                a = self.term_armed
                if not a or a["key"] != key:
                    return
                self.term_armed = None
                self.update_cmd_title()
                if time.time() - a["ts"] > 120:
                    self.notify("The confirmation is older than 2 minutes — not run. Type the command again.", severity="warning")
                    return
                if not t or t["tty"] != a["tty"]:
                    self.notify("Terminal closed — not run", severity="error")
                    return
                tty, label, cmd = a["tty"], a["label"], a["text"]

                def work():
                    ok, msg = send_to_terminal(tty, cmd)
                    if ok:
                        store.add_flow(time.time(), key, f"⌨ {label}", "tcmd", one_line(cmd, 80), "#56d4dd")
                        msg = f"⌘ ⌨ {label}: ran “{one_line(cmd, 50)}”"
                        store._last_terms = 0
                    self.call_from_thread(self.notify, msg, severity="information" if ok else "error",
                                          timeout=4 if ok else 8)
                    self.call_from_thread(self.refresh_data)

                threading.Thread(target=work, daemon=True).start()
                return
            if not t:
                self.notify("The selected terminal is closed", severity="error")
                return
            self.term_armed = dict(key=key, tty=t["tty"], label=t["label"], text=text, ts=time.time())
            event.input.value = ""
            warn = f" {t['cmd']} is running — the text will go to it." if not t["idle"] else ""
            self.notify(f"Confirmed: “{one_line(text, 60)}” → ⌨ {t['label']}. Press Enter on an empty field to run.{warn}",
                        timeout=6, severity="warning" if warn else "information")
            self.update_cmd_title()

        # ------------------------------------------------ commands
        def _default_dir(self) -> str:
            with store.lock:
                t = self._term(self.selected)
                if t and t["cwd"]:
                    return t["cwd"]
                s = next((x for x in store.all_sessions() if x.sid == self.selected), None)
                if s and s.cwd and os.path.isdir(s.cwd):
                    return s.cwd
            return HOME

        def _selected_tty(self) -> str | None:
            with store.lock:
                t = self._term(self.selected)
                if t:
                    return t["tty"]
                s = next((x for x in store.all_sessions() if x.sid == self.selected), None)
                return s.tty if s and s.live and s.tty != "-" else None

        def run_dash_command(self, raw: str):
            try:
                tok = shlex.split(raw)
            except ValueError as e:
                self.notify(f"Could not parse the command: {e}", severity="error")
                return
            if not tok:
                return
            if not tok[0].startswith("/"):
                tok[0] = "/" + tok[0]
            c = tok[0].lower()
            if c in ("/help", "/?"):
                self.notify(HELP_TEXT, title="terminALL", timeout=15)
            elif c == "/create":
                what = tok[1].lower() if len(tok) > 1 else ""
                if what in ("terminal-session", "terminal", "term"):
                    mode = "terminal"
                elif what in ("claude-session", "claude"):
                    mode = "claude"
                else:
                    self.notify("Usage: /create terminal-session [folder] [--name name]  or  /create claude-session …",
                                severity="warning", timeout=8)
                    return
                name, path, rest, i = "", None, tok[2:], 0
                while i < len(rest):
                    if rest[i] in ("--name", "-n") and i + 1 < len(rest):
                        name = rest[i + 1]; i += 2
                    else:
                        path = rest[i]; i += 1
                path = os.path.abspath(os.path.expanduser(path)) if path else self._default_dir()
                if not os.path.isdir(path):
                    self.notify(f"Folder not found: {path}", severity="error")
                    return

                def work():
                    ok, res = create_terminal(path, mode, name)
                    if ok:
                        self.pending_tty = (res, time.time())
                        store._last_terms = 0
                        kind = "Claude session" if mode == "claude" else "Terminal"
                        msg = f"★ New {kind} opened: {res} · {short_path(path)}"
                    else:
                        msg = f"Could not open: {res}"
                    self.call_from_thread(self.notify, msg, severity="information" if ok else "error", timeout=6)
                    self.call_from_thread(self.refresh_data)

                threading.Thread(target=work, daemon=True).start()
            elif c == "/focus":
                tty = self._selected_tty()
                if not tty:
                    self.notify("The selected row has no open window", severity="warning")
                    return

                def work():
                    ok, res = focus_terminal(tty)
                    if not ok:
                        self.call_from_thread(self.notify, res, severity="error")

                threading.Thread(target=work, daemon=True).start()
            else:
                self.notify(f"Unknown command: {tok[0]} — /help", severity="warning")

        def on_input_submitted(self, event):
            if event.input.id == "gcmd":
                raw = event.value.strip()
                event.input.value = ""
                if raw and raw != "/":
                    self.run_dash_command(raw)
                return
            if event.input.id != "cmd":
                return
            text = clean_command(event.value)
            if self.selected and self.selected.startswith("term:"):
                self._submit_terminal(event, text)
                return
            s = self._target()
            if not text:
                if self.armed:
                    with store.lock:
                        self._run_armed(s)
                return
            if not s or not s.live or s.tty == "-":
                self.notify("The selected session is not open — not sent", severity="error")
                return
            st, act = s.activity()
            now = time.time()
            if st == "input?":
                if not (self.confirm and self.confirm[0] == s.sid and self.confirm[1] == text
                        and now - self.confirm[2] < 8):
                    self.confirm = (s.sid, text, now)
                    self.notify(f"{s.name} may be showing a prompt ({act}). Text + Enter could pick "
                                "an option there. Press Enter again to send anyway.",
                                severity="warning", timeout=8)
                    return
            self.confirm = None
            sid, tty, name, busy = s.sid, s.tty, s.name, st == "working"
            event.input.value = ""
            self.notify(f"→ {name} ({tty}) sending…", timeout=2)

            color = s.color

            def work():
                ok, msg = send_to_tty(tty, text)
                if ok:
                    store.add_flow(time.time(), sid, name, "dash", one_line(text, 80), color)
                    msg = f"→ {name}: typed into the input box — press Enter again to submit"
                    self.call_from_thread(self._arm, sid, tty, name, text)
                self.call_from_thread(self.notify, msg, severity="information" if ok else "error",
                                      timeout=5 if ok else 8)
                if not ok:
                    self.call_from_thread(self._restore, sid, text)
                else:
                    self.call_from_thread(self.refresh_data)

            threading.Thread(target=work, daemon=True).start()

        def _arm(self, sid, tty, name, text):
            if self.armed and self.armed["sid"] == sid:
                text = self.armed["text"] + " " + text   # appending: the screen check looks for the original text
            self.armed = dict(sid=sid, tty=tty, name=name, ts=time.time(), text=text)
            with store.lock:
                self.update_cmd_title()

        def _restore(self, sid, text):
            inp = self.query_one("#cmd", Input)
            if not inp.value and self.selected == sid:
                inp.value = text

        def action_toggle_closed(self):
            self.include_closed = not self.include_closed
            self.row_keys = []
            self.render_all()

        # while a window (replies / git diff) is open, main-screen keys must not fire behind it
        MAIN_ACTIONS = {"focus_cmd", "show_reply", "show_diff", "toggle_files", "toggle_flow",
                        "toggle_closed", "focus_gcmd", "blur_cmd"}

        def check_action(self, action, parameters):
            if action in self.MAIN_ACTIONS and len(self.screen_stack) > 1:
                return False
            return True

    return Dash()


def main():
    ap = argparse.ArgumentParser(description="terminALL: Claude Code sessions and terminals in one dashboard (no API calls; sending works with Terminal.app)")
    ap.add_argument("--once", action="store_true", help="print a one-off text snapshot and exit")
    ap.add_argument("--json", action="store_true", help="one-off JSON snapshot")
    ap.add_argument("--all", action="store_true", help="--once/--json: include closed sessions")
    ap.add_argument("--hours", type=float, default=24, help="hours of history to scan (default 24)")
    ap.add_argument("--interval", type=float, default=1.0, help="refresh interval in seconds (default 1.0)")
    a = ap.parse_args()
    store = Store(recent_hours=a.hours)
    if a.once or a.json:
        print_once(store, a.json, a.all)
    else:
        run_tui(store, a.interval)


if __name__ == "__main__":
    main()
