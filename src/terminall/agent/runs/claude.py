"""Claude Code in the background: `claude -p` speaking stream-json both ways. Whatever its permission
settings don't already allow comes to terminALL as a `can_use_tool` control request (the host answers
permission prompts), and becomes an Approval here."""
from __future__ import annotations

from ...claude.transcript import tool_detail, tool_summary
from .base import Activity, Approval, Message, ProcessRun, Resolved, Started, one_line


class ClaudeRun(ProcessRun):
    agent = "claude"
    binary = "claude"

    def __init__(self, root, on_event):
        super().__init__(root, on_event)
        self._started = False
        self._pending: dict[str, dict] = {}          # request id -> the tool input it asked about
        self._tasks: set[str] = set()                # its background tasks still running (Bash in the background)

    def argv(self, binary: str) -> list[str]:
        # AskUserQuestion is left out: a question would wait on a dialog no one sees; asked in its answer
        # instead, it reaches the user (and the next step of a chain)
        return [binary, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                "--permission-prompt-tool", "stdio", "--disallowedTools", "AskUserQuestion"]

    def begin(self, prompt: str) -> None:
        self.send({"type": "user", "message": {"role": "user", "content": prompt}})

    def handle(self, m: dict) -> None:
        kind = m.get("type")
        if kind == "system" and m.get("subtype") == "init":
            if not self._started:
                self._started = True
                self.on_event(Started(str(m.get("session_id") or "")))
        elif kind == "system" and m.get("subtype") == "background_tasks_changed":
            self._tasks = {str(t.get("task_id")) for t in m.get("tasks") or [] if isinstance(t, dict)}
        elif kind == "assistant":
            for block in (m.get("message") or {}).get("content") or []:
                if block.get("type") == "text" and block.get("text", "").strip():
                    self.on_event(Message(block["text"].strip()))
                elif block.get("type") == "tool_use":
                    name = block.get("name", "")
                    self.on_event(Activity(one_line(f"{name} {tool_summary(name, block.get('input') or {})}")))
        elif kind == "control_request":
            self._control(m)
        elif kind == "control_cancel_request":
            rid = str(m.get("request_id") or "")
            if self._pending.pop(rid, None) is not None:
                self.on_event(Resolved(rid))
        elif kind == "result":
            ok = m.get("subtype") == "success" and not m.get("is_error")
            answer = m.get("result") if isinstance(m.get("result"), str) else ""
            if ok and self._tasks:
                # its turn is over but a task it started in the background still runs: when that ends, Claude
                # takes a new turn by itself and answers then. Ending the run now would lose both.
                n = len(self._tasks)
                self.on_event(Activity(f"waits for {n} background task{'s' if n != 1 else ''} it started"))
                return
            error = "" if ok else one_line(answer or m.get("subtype") or "it stopped with an error")
            self.finish(ok, answer.strip() if ok else "", error)

    def _control(self, m: dict) -> None:
        rid = str(m.get("request_id") or "")
        request = m.get("request") or {}
        if request.get("subtype") != "can_use_tool":
            # nothing else is offered to it (no hooks, no SDK servers): say so rather than leave it waiting
            self.send({"type": "control_response", "response": {"subtype": "error", "request_id": rid,
                                                                "error": "terminALL doesn't handle this request."}})
            return
        name = request.get("display_name") or request.get("tool_name") or "a tool"
        tool = request.get("tool_name") or ""
        inp = request.get("input") or {}
        self._pending[rid] = inp
        title = one_line(request.get("description") or f"{name} {tool_summary(tool, inp)}", 200)
        self.on_event(Approval(rid, tool or name, title, change_detail(tool, inp)))    # the tool's own name: what auto mode checks

    def reply(self, approval_id: str, allow: bool) -> bool:
        inp = self._pending.pop(approval_id, None)
        if inp is None:
            return False
        decision = {"behavior": "allow", "updatedInput": inp} if allow else \
                   {"behavior": "deny", "message": "The user denied this in terminALL."}
        self.send({"type": "control_response", "response": {"subtype": "success", "request_id": approval_id,
                                                            "response": decision}})
        self.on_event(Resolved(approval_id))
        return True


DETAIL = 4000


def capped(text: str) -> str:
    return text if len(text) <= DETAIL else text[:DETAIL] + f"\n… ({len(text) - DETAIL:,} more characters not shown)"


def change_detail(tool: str, inp: dict) -> str:
    """What the user approves, in full: the command, or the file and the text it changes."""
    path = inp.get("file_path") or inp.get("notebook_path") or ""
    if tool in ("Edit", "MultiEdit"):
        edits = inp.get("edits") if isinstance(inp.get("edits"), list) else [inp]
        parts = [f"{path}"]
        for e in edits:
            old, new = str(e.get("old_string", "")), str(e.get("new_string", ""))
            parts.append("\n".join(["- " + x for x in old.splitlines()] + ["+ " + x for x in new.splitlines()]))
        return capped("\n\n".join(parts))
    if tool == "Write":
        return capped(f"{path} (whole file)\n\n{inp.get('content', '')}")
    return capped(tool_detail(tool, inp))
