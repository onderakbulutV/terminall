"""Codex in the background: `codex app-server`, JSON-RPC over stdio. One thread, one turn, then the
server is ended. Commands and file changes its approval policy doesn't allow arrive as server
requests, and become Approvals here."""
from __future__ import annotations

from .base import Activity, Approval, Message, ProcessRun, Resolved, Started, one_line

# server requests that are approvals: method -> (kind, the decision words for yes / no)
APPROVALS = {
    "item/commandExecution/requestApproval": ("command", "accept", "decline"),
    "item/fileChange/requestApproval": ("file change", "accept", "decline"),
    "execCommandApproval": ("command", "approved", "denied"),          # the older protocol's names
    "applyPatchApproval": ("file change", "approved", "denied"),
}
APPROVAL_POLICY = "untrusted"        # asks before anything that isn't known to be safe
SANDBOX = "workspace-write"          # writes stay inside the project; more needs an approval


class CodexRun(ProcessRun):
    agent = "codex"
    binary = "codex"

    def __init__(self, root, on_event):
        super().__init__(root, on_event)
        self._next = 0
        self._calls: dict[int, str] = {}             # our request id -> method
        self._pending: dict[str, tuple] = {}         # approval id -> (server request id, yes, no)
        self._changes: dict[str, str] = {}           # file change item id -> what it changes
        self._prompt = ""
        self._thread = ""
        self._last = ""                              # its latest message: the answer when the turn ends

    def argv(self, binary: str) -> list[str]:
        return [binary, "app-server"]

    def begin(self, prompt: str) -> None:
        self._prompt = prompt
        self._call("initialize", {"clientInfo": {"name": "terminall", "title": "terminALL", "version": "1"}})

    def _call(self, method: str, params: dict) -> None:
        self._next += 1
        self._calls[self._next] = method
        self.send({"jsonrpc": "2.0", "id": self._next, "method": method, "params": params})

    def handle(self, m: dict) -> None:
        method = m.get("method")
        if method and "id" in m:
            return self._request(m)
        if method:
            return self._notification(method, m.get("params") or {})
        if "id" in m:
            self._response(self._calls.pop(m["id"], ""), m)

    def _response(self, method: str, m: dict) -> None:
        if "error" in m:
            why = (m.get("error") or {}).get("message") or "unknown error"
            return self.finish(False, "", one_line(f"Codex refused {method or 'a request'}: {why}"))
        result = m.get("result") or {}
        if method == "initialize":
            self.send({"jsonrpc": "2.0", "method": "initialized"})
            self._call("thread/start", {"cwd": self.root, "approvalPolicy": APPROVAL_POLICY, "sandbox": SANDBOX})
        elif method == "thread/start":
            self._thread = ((result.get("thread") or {}).get("id")) or ""
            self.on_event(Started(self._thread))
            self._call("turn/start", {"threadId": self._thread, "input": [{"type": "text", "text": self._prompt}]})

    def _request(self, m: dict) -> None:
        method, params = m["method"], m.get("params") or {}
        if method not in APPROVALS:
            # questions, logins and the like have no place in a background run: refuse, don't leave it waiting
            self.send({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32601,
                                                                 "message": "terminALL doesn't handle this request."}})
            return
        kind, yes, no = APPROVALS[method]
        aid = str(m["id"])
        self._pending[aid] = (m["id"], yes, no)
        if kind == "command":
            command = params.get("command")
            command = " ".join(command) if isinstance(command, list) else str(command or "")
            title, detail = one_line(f"run {command}", 200), command
        else:
            detail = self._changes.get(params.get("itemId") or "", "") or str(params.get("grantRoot") or "")
            title = one_line(f"change files: {detail}" if detail else "change files", 200)
        reason = params.get("reason")
        if reason:
            detail = f"{detail}\n\nWhy: {reason}" if detail else f"Why: {reason}"
        if len(detail) > 4000:
            detail = detail[:4000] + f"\n… ({len(detail) - 4000:,} more characters not shown)"
        self.on_event(Approval(aid, kind, title, detail))

    def _notification(self, method: str, p: dict) -> None:
        item = p.get("item") or {}
        if method == "item/started" and item.get("type") == "commandExecution":
            command = item.get("command")
            command = " ".join(command) if isinstance(command, list) else str(command or "")
            self.on_event(Activity(one_line(f"runs {command}")))
        elif method == "item/started" and item.get("type") == "fileChange":
            paths = [str(c.get("path", "")) for c in item.get("changes") or [] if isinstance(c, dict)]
            self._changes[item.get("id", "")] = ", ".join(paths)
            self.on_event(Activity(one_line("edits " + (", ".join(paths) or "files"))))
        elif method == "item/completed" and item.get("type") == "agentMessage" and (item.get("text") or "").strip():
            self._last = item["text"].strip()
            self.on_event(Message(self._last))
        elif method == "serverRequest/resolved":
            aid = str(p.get("requestId"))
            if self._pending.pop(aid, None) is not None:
                self.on_event(Resolved(aid))
        elif method == "turn/completed":
            turn = p.get("turn") or {}
            finals = [i.get("text", "") for i in turn.get("items") or []
                      if i.get("type") == "agentMessage" and (i.get("text") or "").strip()]
            answer = (finals[-1] if finals else self._last).strip()
            status = turn.get("status")
            error = (turn.get("error") or {}).get("message") or ("" if status == "completed" else f"the turn {status}")
            self.finish(status == "completed", answer if status == "completed" else "", one_line(error))

    def reply(self, approval_id: str, allow: bool) -> bool:
        pending = self._pending.pop(approval_id, None)
        if pending is None:
            return False
        request_id, yes, no = pending
        self.send({"jsonrpc": "2.0", "id": request_id, "result": {"decision": yes if allow else no}})
        self.on_event(Resolved(approval_id))
        return True
