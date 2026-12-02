"""Incremental parser for Claude Code transcript files (~/.claude/projects/**/<session>.jsonl)."""
from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass, field

from ..formatting import one_line, parse_ts, short_path
from .pricing import message_cost


EDIT_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
DETAIL_CHARS = 2000     # a tool's full input, kept for the timeline
OUTPUT_CHARS = 2000     # the end of a failed tool's output (successful output isn't kept)

_ABS_PATH_RE = re.compile(r'"(/(?:Users|Volumes|opt|private)/[^"\n]+)"|\'(/(?:Users|Volumes|opt|private)/[^\'\n]+)\'|(/(?:Users|Volumes|opt|private)/[^\s"\';|&)]+)')


def extract_dirs(inp: dict) -> set[str]:
    """Extracts folders from absolute paths in a tool input (used to attribute disk changes to a session)."""
    out = set()
    for v in inp.values():
        if not isinstance(v, str) or "/" not in v:
            continue
        for m in _ABS_PATH_RE.finditer(v):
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

def tool_detail(name: str, inp: dict) -> str:
    """A tool call's input in full, for the timeline: the command for Bash, else its fields."""
    inp = inp or {}
    if name == "Bash" and inp.get("command"):
        text = "$ " + str(inp["command"]) + (f"\n# {inp['description']}" if inp.get("description") else "")
    else:
        text = "\n".join(f"{k}: {v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)}"
                         for k, v in inp.items() if k not in ("old_string", "new_string", "content"))
    return clip(text, DETAIL_CHARS)


def clip(text: str, n: int, tail: bool = False) -> str:
    """At most n characters: the start (or, with tail, the end) of the text, marked when cut."""
    text = text or ""
    if len(text) <= n:
        return text
    return "…" + text[-(n - 1):] if tail else text[: n - 1] + "…"


def result_text(content) -> str:
    """The text of a tool_result's content (a string, or a list of text blocks)."""
    if isinstance(content, str):
        return content
    return "\n".join(b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text")


_PASTE = re.compile(r'\n*<pasted_content id="([^"]*)">\n(.*?)\n</pasted_content id="\1">\n*', re.S)


def unwrap_pastes(text: str) -> str:
    """A prompt with Claude Code's paste markers removed. A long paste is recorded between
    <pasted_content> tags, and a paste that arrived in pieces continues as typed text after them."""
    return _PASTE.sub(lambda m: m.group(2), text) if "<pasted_content" in text else text


def context_tokens(usage: dict) -> int:
    """Tokens the model saw for a reply: the prompt side of its last main iteration. The top-level
    usage sums every iteration (and advisor calls), so it would overstate the context."""
    its = [it for it in usage.get("iterations") or [] if it.get("type", "message") == "message"]
    u = its[-1] if its else usage
    return sum(u.get(k, 0) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))


def _well_formed(kind: str, m) -> bool:
    """Does a user/assistant record have the fields this parser relies on? (format check)"""
    if not isinstance(m, dict):
        return False
    if kind == "user":
        return isinstance(m.get("content"), (str, list))
    model = m.get("model")
    return (bool(model) and isinstance(m.get("content"), list)
            and (model == "<synthetic>" or isinstance(m.get("usage"), dict)))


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
    detail: str = ""            # the full input (command, path, query) for the timeline
    output: str = ""            # the end of the output, kept only when the tool failed

@dataclass
class Transcript:
    # The dashboard keeps only recent events, turns and edits in memory; --report turns this off so a
    # long day is counted in full
    trim = True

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
    last_interrupt: float = 0.0                     # when a turn was last interrupted (Esc, or Codex's abort)
    desc: str = ""                                  # subagent description (from .meta.json)
    context: int = 0                                # tokens in the context window at the latest message
    context_peak: int = 0                           # largest context seen (a compaction reports its size)
    lines_seen: int = 0                             # every complete line read, of any type
    records: int = 0                                # user/assistant messages read as expected
    bad: int = 0                                    # user/assistant lines that couldn't be read (format check)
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
            self.lines_seen += 1
            self._line(raw, is_agent)
        if not Transcript.trim:
            return
        if len(self.events) > 1500:
            self.events = self.events[-1000:]
        if len(self.turns) > 60:
            self.turns = self.turns[-40:]
        if len(self.edits) > 200:
            self.edits = self.edits[-200:]

    def _line(self, raw: bytes, is_agent: bool):
        head = raw[:400]
        if not any(t in raw for t in (b'"type":"assistant"', b'"type":"user"', b'"type":"ai-title"',
                                      b'"type":"last-prompt"', b'"subtype":"compact_boundary"')):
            return
        if b'"type":"api-request' in head or b'"type":"file-history' in head:
            return
        try:
            d = json.loads(raw)
        except Exception:
            self.bad += 1           # a complete line that looked like a message but isn't valid JSON
            return
        t = d.get("type")
        if t == "ai-title":
            self.title = d.get("aiTitle") or self.title
            return
        if t == "last-prompt":
            self.last_prompt = d.get("lastPrompt") or self.last_prompt
            return
        if t == "system":
            if d.get("subtype") == "compact_boundary":
                pre = (d.get("compactMetadata") or {}).get("preTokens") or 0
                self.context_peak = max(self.context_peak, pre)
                self.context = 0        # unknown until the next reply reports it
            return
        ts = parse_ts(d.get("timestamp"))
        if ts:
            self.last_ts = max(self.last_ts, ts)
        if d.get("cwd"):
            self.cwd = d["cwd"]
        m = d.get("message")
        if t in ("assistant", "user"):
            if _well_formed(t, m):
                self.records += 1
            else:
                self.bad += 1
        m = m if isinstance(m, dict) else {}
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
                ctx = context_tokens(m.get("usage") or {})
                if ctx:
                    self.context = ctx
                    self.context_peak = max(self.context_peak, ctx)
            for blk in content if isinstance(content, list) else []:
                bt = blk.get("type")
                if bt == "tool_use":
                    name = blk.get("name") or "?"
                    inp = blk.get("input") or {}
                    ev = Event(ts, name, one_line(tool_summary(name, inp), 120), is_agent,
                               path=inp.get("file_path") or inp.get("notebook_path") or "",
                               detail=tool_detail(name, inp))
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
                            if ev.error:
                                ev.output = clip(result_text(blk.get("content")), OUTPUT_CHARS, tail=True)
                if not has_result:
                    prompt = " ".join(b.get("text", "") for b in content
                                      if isinstance(b, dict) and b.get("type") == "text")
            elif isinstance(content, str):
                prompt = content
            if prompt is not None and not d.get("isMeta"):
                prompt = unwrap_pastes(prompt)
                self.last_kind = "user"
                if len(self.pending) > 50:
                    self.pending.clear()
                ptxt = prompt.strip()
                if ptxt.startswith("[Request interrupted"):
                    self.last_interrupt = ts or time.time()
                if ptxt and not ptxt.startswith("<") and not ptxt.startswith("[Request interrupted"):
                    self.events.append(Event(ts, "prompt", one_line(ptxt, 160), is_agent, kind="prompt"))
                    self.turns.append([ts, "user", ptxt])
