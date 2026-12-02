"""Who turns a request into tasks. Every provider gets only the user's request and the names of the
open projects: no paths, transcripts, terminal output or repository contents. What comes back is
treated as untrusted text and checked (validate() below).

- FakeProvider: splits the request by the project names it mentions. For tests and the demo, and
  usable without any account.
- AnthropicProvider: Claude through the official SDK, with the API key the user saved in the
  window's Settings (kept in the macOS Keychain). It never falls back to other credentials on the
  machine: without a saved key it refuses."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

MAX_TASKS = 12
DEFAULT_MODEL = "claude-opus-5-5"
API_URL = "https://api.anthropic.com"
INSTALL_HINT = "pip install 'terminall[agent]'  (from a clone: .venv/bin/pip install 'anthropic>=2.0')"


@dataclass
class Plan:
    tasks: list[dict] = field(default_factory=list)     # project, goal, changes, constraints, acceptance, assumptions, source
    questions: list[str] = field(default_factory=list)  # what the provider couldn't decide


class ProviderError(Exception):
    """A request that couldn't be drafted; the message is safe to show (it never contains the key)."""


class FakeProvider:
    name = "fake"
    label = "Built-in splitter (no AI)"

    def plan(self, request: str, project_names: list[str]) -> Plan:
        pieces = re.split(r"[.;\n]+|\s+(?:and|also|then)\s+", request)
        clauses = [re.sub(r"^(?:and|also|then)\s+", "", c.strip(" ,"), flags=re.I) for c in pieces if c.strip(" ,")]
        tasks: dict[str, dict] = {}
        questions, last = [], None
        for clause in clauses:
            named = [n for n in project_names if re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", clause, re.I)]
            project = named[0] if named else last
            if project is None:
                questions.append(f"Which project is “{clause}” for?")
                continue
            last = project
            task = tasks.setdefault(project, {
                "project": project, "goal": "", "changes": [], "source": "",
                "constraints": ["Keep existing behaviour and tests working", "Change only what this task needs"],
                "acceptance": ["The project's tests pass", "The change is described in a short summary"],
                "assumptions": [f"“{project}” is the open repository with that name"]})
            sentence = clause[0].upper() + clause[1:]
            task["changes"].append(sentence)
            task["goal"] = task["goal"] or sentence
            task["source"] = (task["source"] + " · " if task["source"] else "") + clause
        return Plan(list(tasks.values()), questions)


SYSTEM = """You turn one developer request into separate coding tasks, one per project.

You get the request and the names of the projects that are open on the developer's machine. For each
project the request mentions, write one task with:
- project: exactly one of the given names, or "" when the request names a project that isn't listed
- goal: one sentence
- changes: the requested changes, one per item
- constraints: what must not change or break; include requirements the user stated
- acceptance: how to tell the task is done
- assumptions: anything you assumed that the developer should confirm
- source: the words of the request this task comes from
Keep each task to what the request asks for that project. Don't invent work the request doesn't ask
for. If part of the request fits no project, add a question instead of a task."""

SCHEMA = {
    "type": "object",
    "properties": {
        "tasks": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "project": {"type": "string"}, "goal": {"type": "string"},
                "changes": {"type": "array", "items": {"type": "string"}},
                "constraints": {"type": "array", "items": {"type": "string"}},
                "acceptance": {"type": "array", "items": {"type": "string"}},
                "assumptions": {"type": "array", "items": {"type": "string"}},
                "source": {"type": "string"},
            },
            "required": ["project", "goal", "changes", "constraints", "acceptance", "assumptions", "source"],
            "additionalProperties": False}},
        "questions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["tasks", "questions"],
    "additionalProperties": False,
}


class AnthropicProvider:
    name = "anthropic"
    label = "Claude (your Anthropic API key)"

    def __init__(self, api_key: str | None, model: str = DEFAULT_MODEL, client=None):
        self.api_key, self.model, self._client = api_key, model or DEFAULT_MODEL, client

    def payload(self, request: str, project_names: list[str]) -> dict:
        """The whole request body: the system prompt, the user's request and the project names."""
        listing = json.dumps(sorted(project_names), ensure_ascii=False)
        return {
            "model": self.model,
            "max_tokens": 16000,
            "system": SYSTEM,
            "output_config": {"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
            "messages": [{"role": "user", "content": f"Open projects: {listing}\n\nRequest:\n{request}"}],
        }

    def client(self):
        if self._client is not None:
            return self._client
        if not self.api_key:
            raise ProviderError("No API key is saved: add yours in Settings › Agent.")
        try:
            import anthropic
        except ImportError:
            raise ProviderError(f"The Anthropic SDK isn't installed: {INSTALL_HINT}") from None
        # the key and the host are explicit: the SDK then reads no credential from the environment or a
        # saved login, and an ANTHROPIC_BASE_URL set for something else can't send this key elsewhere
        self._client = anthropic.Anthropic(api_key=self.api_key, base_url=API_URL, max_retries=2, timeout=120)
        return self._client

    def plan(self, request: str, project_names: list[str]) -> Plan:
        client = self.client()
        try:
            response = client.messages.create(**self.payload(request, project_names))
        except Exception as e:                          # the SDK's errors never carry the key
            raise ProviderError(_api_error(e)) from None
        if getattr(response, "stop_reason", "") == "refusal":
            raise ProviderError("Claude declined to draft this request.")
        if getattr(response, "stop_reason", "") == "max_tokens":
            raise ProviderError("The drafts were too long and got cut off — split the request.")
        text = next((b.text for b in response.content if getattr(b, "type", "") == "text"), "")
        try:
            data = json.loads(text)
        except ValueError:
            raise ProviderError("The reply wasn't the expected JSON.") from None
        return Plan(data.get("tasks") or [], data.get("questions") or [])


def _api_error(e: Exception) -> str:
    kind = type(e).__name__
    status = getattr(e, "status_code", None)
    if kind == "AuthenticationError" or status == 401:
        return "The API key was refused — check it in Settings › Agent."
    if kind == "RateLimitError" or status == 429:
        return "Rate limited by the API — try again in a minute."
    if kind in ("APIConnectionError", "APITimeoutError"):
        return "Couldn't reach the Anthropic API."
    return f"The API returned an error ({kind}{f' {status}' if status else ''})."


def validate(plan: Plan, project_names: list[str]) -> Plan:
    """Keeps what is usable from a provider's answer: strings only, a known project name or "", sizes capped."""
    names = {n.casefold(): n for n in project_names}
    text = lambda v: v if isinstance(v, str) else ""
    items = lambda v: [x for x in v if isinstance(x, str)] if isinstance(v, list) else []
    tasks = []
    for t in plan.tasks[:MAX_TASKS] if isinstance(plan.tasks, list) else []:
        if not isinstance(t, dict) or not text(t.get("goal")).strip():
            continue
        tasks.append({
            "project": names.get(text(t.get("project")).casefold(), text(t.get("project"))),
            "goal": text(t.get("goal")), "changes": items(t.get("changes")),
            "constraints": items(t.get("constraints")), "acceptance": items(t.get("acceptance")),
            "assumptions": items(t.get("assumptions")), "source": text(t.get("source")),
        })
    questions = [q for q in plan.questions if isinstance(q, str)][:MAX_TASKS] if isinstance(plan.questions, list) else []
    return Plan(tasks, questions)
