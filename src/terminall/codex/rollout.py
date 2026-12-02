"""Incremental parser for Codex rollout files (~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<thread>.jsonl).

Each line is {"timestamp", "type", "payload"}. Codex writes its history in one of two modes, named in
the first session_meta line:

- paginated: what happened arrives as event_msg/item_completed items (UserMessage, AgentMessage,
  CommandExecution, FileChange…); the tool calls themselves are response_item lines whose output
  follows when the call returns.
- legacy: user_message / agent_message / patch_apply_end events, and commands as function_call
  response items with their function_call_output.

The result fills the same fields as a Claude transcript (events, turns, edits, pending tools,
context), so the dashboard shows both the same way. Costs stay at zero: Codex is paid through a
ChatGPT plan, and its own usage limits are kept in `limits` instead."""
from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass, field

from ..claude.transcript import DETAIL_CHARS, OUTPUT_CHARS, Event, Transcript, clip
from ..formatting import one_line, parse_ts, short_path

# Lines that carry nothing the dashboard shows; skipped before parsing the JSON
_SKIP = (b'"type":"world_state"', b'"type":"reasoning"', b'"type":"additional_tools"',
         b'"type":"configuration_update"', b'"type":"thread_settings_applied"', b'"type":"dynamic_tools_updated"')
_EXEC_CMD = re.compile(r'\bcmd\s*:\s*"((?:[^"\\]|\\.)*)"')
SHELL_TOOLS = ("shell", "exec_command", "local_shell", "container.exec")


@dataclass
class RateLimit:
    used_percent: float
    window_minutes: int
    resets_at: float        # Unix seconds; 0 when unknown


def _rate_limit(d) -> RateLimit | None:
    if not isinstance(d, dict) or not isinstance(d.get("used_percent"), (int, float)):
        return None
    return RateLimit(float(d["used_percent"]), int(d.get("window_minutes") or 0), float(d.get("resets_at") or 0))


def _texts(content) -> str:
    """The text of a message's content items ({"type": "text"|"Text"|"input_text"|"output_text", "text"})."""
    if isinstance(content, str):
        return content
    return "\n".join(c.get("text", "") for c in content or [] if isinstance(c, dict) and isinstance(c.get("text"), str))


def _path(p: str) -> str:
    return p[len("file://"):] if isinstance(p, str) and p.startswith("file://") else p or ""


@dataclass
class CodexTranscript(Transcript):
    thread_id: str = ""
    history_mode: str = "legacy"
    cli_version: str = ""
    window: int = 0                                  # the model's context window, as Codex reports it
    busy: bool = False                               # a turn is running (task_started without its end)
    busy_since: float = 0.0
    limits: dict = field(default_factory=dict)       # "primary"/"secondary" -> RateLimit, "plan", "ts"
    _counted: dict = field(default_factory=dict)     # token_count usage, used when the file has no usage records
    _records: bool = False                           # the file has per-response token_usage_record lines

    def update(self, is_agent: bool = False):
        super().update(is_agent)
        if not self._records:
            self.msgs = self._counted

    def _line(self, raw: bytes, is_agent: bool):
        head = raw[:160]
        if any(s in head for s in _SKIP):
            return
        try:
            d = json.loads(raw)
        except Exception:
            self.bad += 1
            return
        if not isinstance(d, dict) or not isinstance(d.get("payload"), dict):
            self.bad += 1
            return
        self.records += 1
        ts = parse_ts(d.get("timestamp"))
        if ts:
            self.last_ts = max(self.last_ts, ts)
        t, p = d.get("type"), d["payload"]
        if t == "session_meta":
            self.thread_id = p.get("id") or self.thread_id
            self.cwd = p.get("cwd") or self.cwd
            self.history_mode = p.get("history_mode") or "legacy"
            self.cli_version = p.get("cli_version") or self.cli_version
        elif t == "turn_context":
            self.model = p.get("model") or self.model
            self.cwd = p.get("cwd") or self.cwd
        elif t == "token_usage_record":
            self._usage_record(ts, p)
        elif t == "event_msg":
            self._event(ts, p, is_agent)
        elif t == "response_item":
            self._response_item(ts, p, is_agent)

    # ---- usage
    def _usage_record(self, ts: float, p: dict):
        u = p.get("usage") or {}
        key = p.get("response_id") or f"r{len(self.msgs)}"
        if not self._records:
            self._records, self.msgs = True, {}
        self.msgs[key] = (ts, 0.0, int(u.get("output_tokens") or 0), int(u.get("total_tokens") or 0), self.model)

    def _token_count(self, ts: float, p: dict):
        info = p.get("info") or {}
        last = info.get("last_token_usage") or {}
        if last:
            self._counted[f"t{len(self._counted)}"] = (ts, 0.0, int(last.get("output_tokens") or 0),
                                                       int(last.get("total_tokens") or 0), self.model)
            ctx = int(last.get("total_tokens") or 0) - int(last.get("reasoning_output_tokens") or 0)
            if ctx > 0:
                self.context = ctx
                self.context_peak = max(self.context_peak, ctx)
        if info.get("model_context_window"):
            self.window = int(info["model_context_window"])
        rl = p.get("rate_limits") or {}
        primary, secondary = _rate_limit(rl.get("primary")), _rate_limit(rl.get("secondary"))
        if primary or secondary:
            self.limits = {"primary": primary, "secondary": secondary, "plan": rl.get("plan_type") or "", "ts": ts}

    # ---- events
    def _event(self, ts: float, p: dict, is_agent: bool):
        kind = p.get("type")
        if kind == "task_started" or kind == "turn_started":
            self.busy, self.busy_since = True, ts
            if p.get("model_context_window"):
                self.window = int(p["model_context_window"])
        elif kind in ("task_complete", "turn_complete", "turn_aborted"):
            self.busy, self.busy_since = False, ts
            self.last_stop = "end_turn"
            if kind == "turn_aborted":            # an interrupted turn: its answer may be partial
                self.last_interrupt = ts
            self.pending.clear()
        elif kind == "token_count":
            self._token_count(ts, p)
        elif kind == "item_completed":
            self._item(ts, p.get("item") or {}, is_agent)
        elif kind == "user_message" and self.history_mode != "paginated":
            self._prompt(ts, p.get("message") or "", is_agent)
        elif kind == "agent_message" and self.history_mode != "paginated":
            self._reply(ts, p.get("message") or "")
        elif kind == "patch_apply_end" and p.get("success", True):
            self._file_changes(ts, p.get("changes") or {}, is_agent)
        elif kind == "web_search_end" and self.history_mode != "paginated":
            self._tool(ts, "WebSearch", p.get("query") or "", is_agent, done=ts)

    def _item(self, ts: float, it: dict, is_agent: bool):
        kind = it.get("type")
        if kind == "UserMessage":
            self._prompt(ts, _texts(it.get("content")), is_agent)
        elif kind == "AgentMessage":
            self._reply(ts, _texts(it.get("content")))
        elif kind == "CommandExecution":
            self._command(ts, it, is_agent)
        elif kind == "FileChange" and it.get("status", "completed") == "completed":
            self._file_changes(ts, it.get("changes") or {}, is_agent)
        elif kind in ("WebSearch", "Extension") and it.get("query"):
            self._tool(ts, "WebSearch", it["query"], is_agent, done=ts)
        elif kind == "McpToolCall":
            self._tool(ts, f"mcp {it.get('server', '')}.{it.get('tool', '')}".strip(), "", is_agent, done=ts,
                       error=it.get("status") == "failed")

    def _prompt(self, ts: float, text: str, is_agent: bool):
        text = text.strip()
        if not text:
            return
        self.last_kind = "user"
        self.last_prompt = text
        self.events.append(Event(ts, "prompt", one_line(text, 160), is_agent, kind="prompt"))
        self.turns.append([ts, "user", text])

    def _reply(self, ts: float, text: str):
        text = text.strip()
        if not text:
            return
        self.last_kind = "text"
        if self.turns and self.turns[-1][1] == "assistant":
            self.turns[-1][2] += "\n\n" + text
            self.turns[-1][0] = ts
        else:
            self.turns.append([ts, "assistant", text])

    def _tool(self, ts: float, tool: str, text: str, is_agent: bool, path: str = "", done: float = 0.0,
              error: bool = False, detail: str = "", output: str = "") -> Event:
        ev = Event(ts, tool, one_line(text, 120), is_agent, path=path, done=done, error=error,
                   detail=clip(detail or text, DETAIL_CHARS), output=clip(output, OUTPUT_CHARS, tail=True) if error else "")
        self.events.append(ev)
        self.last_kind = "tool"
        if path:
            self.dirs[os.path.dirname(path)] = ts
        return ev

    def _command(self, ts: float, it: dict, is_agent: bool):
        dur = it.get("duration") or {}
        took = (dur.get("secs") or 0) + (dur.get("nanos") or 0) / 1e9 if isinstance(dur, dict) else 0
        start = ts - took
        error = it.get("status") == "failed" or it.get("exit_code") not in (0, None)
        cwd = _path(it.get("cwd"))
        command = it.get("command")
        command_line = command[-1] if isinstance(command, list) and command else str(command or "")
        output = ""
        if error:
            output = (it.get("aggregated_output") or "").rstrip()
            output = (output + "\n" if output else "") + f"exit code {it.get('exit_code')}"
        extra = dict(detail=f"$ {command_line}" + (f"\n# in {cwd}" if cwd else ""), output=output)
        parsed = [c for c in it.get("parsed_cmd") or [] if isinstance(c, dict)]
        kinds = {c.get("type") for c in parsed}
        if parsed and kinds <= {"read"}:
            for c in parsed:
                path = c.get("path") or c.get("name") or ""
                full = os.path.join(cwd, path) if cwd and path and not os.path.isabs(path) else path
                self._tool(start, "Read", short_path(full), is_agent, path=full, done=ts, error=error, **extra)
            return
        if parsed and kinds <= {"search", "list_files"}:
            c = parsed[0]
            tool = "Grep" if c.get("type") == "search" else "Glob"
            self._tool(start, tool, c.get("query") or c.get("path") or c.get("cmd") or "", is_agent, done=ts,
                       error=error, **extra)
            return
        cmd = (parsed[0].get("cmd") if parsed else "") or command_line
        self._tool(start, "Bash", cmd, is_agent, done=ts, error=error, **extra)

    def _file_changes(self, ts: float, changes: dict, is_agent: bool):
        for path, change in changes.items():
            kind = (change or {}).get("type") if isinstance(change, dict) else ""
            if isinstance(change, dict) and len(change) == 1 and kind is None:
                kind = next(iter(change))                      # legacy: {"update": {...}} / {"add": {...}}
            tool = "Write" if kind == "add" else "Edit"
            diff = (change or {}).get("unified_diff") if isinstance(change, dict) else ""
            self._tool(ts, tool, short_path(path), is_agent, path=path, done=ts,
                       detail=f"{kind or 'update'} {path}" + (f"\n{diff}" if diff else ""))
            self.edits.append((ts, path, tool))

    # ---- tool calls (pending until their output arrives)
    def _response_item(self, ts: float, p: dict, is_agent: bool):
        kind = p.get("type")
        if kind in ("custom_tool_call", "function_call", "local_shell_call"):
            call_id = p.get("call_id") or p.get("id")
            if not call_id or p.get("status") == "incomplete":
                return
            text = self._call_text(p)
            if self.history_mode == "paginated":
                # what the call did arrives as an item_completed; until then it only shows as running
                self.pending[call_id] = Event(ts, "Bash", one_line(text, 120), is_agent)
            else:
                self.pending[call_id] = self._tool(ts, "Bash", text, is_agent)
        elif kind in ("custom_tool_call_output", "function_call_output"):
            ev = self.pending.pop(p.get("call_id"), None)
            if ev:
                ev.done = ts

    @staticmethod
    def _call_text(p: dict) -> str:
        if p.get("type") == "local_shell_call":
            cmd = ((p.get("action") or {}).get("command")) or []
            return " ".join(cmd) if isinstance(cmd, list) else str(cmd)
        raw = p.get("input") or p.get("arguments") or ""
        if "apply_patch" in raw:
            return "apply_patch"
        m = _EXEC_CMD.search(raw)
        if m:
            try:
                return json.loads('"' + m.group(1) + '"')
            except Exception:
                return m.group(1)
        try:
            args = json.loads(raw)
        except Exception:
            return p.get("name") or "tool"
        cmd = args.get("command") or args.get("cmd") if isinstance(args, dict) else None
        if isinstance(cmd, list):
            return cmd[-1] if cmd[:2] in (["bash", "-lc"], ["/bin/zsh", "-lc"], ["zsh", "-lc"]) else " ".join(cmd)
        return str(cmd or p.get("name") or "tool")


def limits_summary(limits: dict, now: float, resets: bool = True) -> str:
    """"5h 12% (resets 15:20) · week 3% (resets Wed 09:00)" from a rollout's latest usage limits."""
    parts = []
    for key in ("primary", "secondary"):
        rl = limits.get(key) if limits else None
        if not rl or (rl.resets_at and rl.resets_at <= now):
            continue                     # unknown, or the window has reset since Codex last wrote it down
        name = "5h" if rl.window_minutes == 300 else "week" if rl.window_minutes == 10080 else f"{rl.window_minutes}m"
        text = f"{name} {rl.used_percent:g}%"
        if resets and rl.resets_at > now:
            fmt = "%H:%M" if rl.resets_at - now < 20 * 3600 else "%a %H:%M"
            text += f" (resets {time.strftime(fmt, time.localtime(rl.resets_at))})"
        parts.append(text)
    return " · ".join(parts)
