"""Who turns a request into tasks. For a draft, every provider gets only the user's request and the names
of the open projects: no paths, transcripts, terminal output or repository contents. What comes back is
treated as untrusted text and checked (validate() below). The same providers can also supervise an agent
(ask(), supervisor.py): that call gets the agent's definition and its messages, workers' answers included.

- FakeProvider: splits the request by the project names it mentions. For tests and the demo, and
  usable without any account.
- ClaudeCodeProvider, CodexProvider: the user's own Claude or ChatGPT plan, through the official
  `claude` and `codex` command-line tools they are signed in to. No API key.
- AnthropicProvider: Claude through the official SDK, with the API key the user saved in the
  window's Settings (kept in the macOS Keychain). It never falls back to other credentials on the
  machine: without a saved key it refuses."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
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
        pieces = re.split(r"[.;\n]+|,?\s+(?:and|also|then)\s+", request)
        clauses = [re.sub(r"^(?:and|also|then)\s+", "", c.strip(" ,"), flags=re.I) for c in pieces if c.strip(" ,")]
        steps = self._steps(clauses, project_names)
        if steps:
            return steps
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

    @staticmethod
    def _steps(clauses: list[str], project_names: list[str]) -> Plan | None:
        """A chain when two or more clauses each name an agent ("have Codex review it in acme-api, then
        have Claude fix it in mobile-app"): one step per such clause, in order."""
        agent = lambda c: "codex" if re.search(r"\bcodex\b", c, re.I) else "claude" if re.search(r"\bclaude\b", c, re.I) else ""
        named = [(c, agent(c)) for c in clauses if agent(c)]
        if len(named) < 2:
            return None
        tasks, last = [], None
        for i, (clause, who) in enumerate(named):
            found = [n for n in project_names if re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", clause, re.I)]
            last = found[0] if found else last
            if last is None:
                return Plan([], [f"Which project is “{clause}” for?"])
            sentence = clause[0].upper() + clause[1:]
            tasks.append({"project": last, "agent": who, "after": i - 1, "goal": sentence, "changes": [sentence],
                          "constraints": (["Don't change any files; answer with a report"] if i < len(named) - 1
                                          else ["Use the answer of the earlier step attached below"]),
                          "acceptance": ["The answer says what was done"], "assumptions": [], "source": clause})
        return Plan(tasks, [])


SYSTEM = """You turn one developer request into separate coding tasks, one per project.

You get the request and the names of the projects that are open on the developer's machine. Each task
is typed into a Claude Code or Codex session working in that project. For each project the request
mentions, write one task with:
- project: exactly one of the given names, or "" when the request names a project that isn't listed
- agent: "codex" or "claude" when the request says which one should do the task, otherwise "any"
- after: -1, or the position (from 0) of an earlier task whose result this task needs (see steps below)
- goal: one sentence
- changes: the requested changes, one per item
- constraints: what must not change or break; include requirements the user stated
- acceptance: how to tell the task is done
- assumptions: anything you assumed that the developer should confirm
- source: the words of the request this task comes from
Keep each task to what the request asks for that project. Don't invent work the request doesn't ask
for. If part of the request fits no project, add a question instead of a task.
Steps: when the request asks for work in order, where one session's answer feeds the next (for example
"have Codex write a report, then have Claude implement it", or "use Codex for the plan, then Claude"),
write one task per step, in order, and set the later task's after to the earlier task's position. The
earlier session's final answer will be attached to the later task's prompt, so the later task should
say how to use it (for example: implement the report attached below). A step that only produces a
report or a plan should say, in its constraints, not to change any files."""

DRAFT_LANGUAGES = ("English", "Turkish", "German", "French", "Spanish", "same")   # "same": the request's own



def language_line(language: str = "English") -> str:
    if language == "same":
        return "Write every task in the language the request is written in."
    if language not in DRAFT_LANGUAGES:
        language = "English"
    return f"Write every task in {language}, whatever language the request is written in."


def system_prompt(instructions: str = "", language: str = "English") -> str:
    """The built-in instructions with the draft language, then the developer's own standing ones
    (Settings › Agent), if any."""
    base = f"{SYSTEM}\n{language_line(language)}"
    own = (instructions or "").strip()
    if not own:
        return base
    return (f"{base}\n\nThe developer's standing instructions. Follow them when you write each task, "
            f"unless the request says otherwise:\n{own}")


SCHEMA = {
    "type": "object",
    "properties": {
        "tasks": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "project": {"type": "string"}, "agent": {"type": "string", "enum": ["claude", "codex", "any"]},
                "after": {"type": "integer"}, "goal": {"type": "string"},
                "changes": {"type": "array", "items": {"type": "string"}},
                "constraints": {"type": "array", "items": {"type": "string"}},
                "acceptance": {"type": "array", "items": {"type": "string"}},
                "assumptions": {"type": "array", "items": {"type": "string"}},
                "source": {"type": "string"},
            },
            "required": ["project", "agent", "after", "goal", "changes", "constraints", "acceptance", "assumptions",
                         "source"],
            "additionalProperties": False}},
        "questions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["tasks", "questions"],
    "additionalProperties": False,
}


class AnthropicProvider:
    name = "anthropic"
    label = "Claude (your Anthropic API key)"

    def __init__(self, api_key: str | None, model: str = DEFAULT_MODEL, client=None, instructions: str = "",
                 language: str = "English"):
        self.api_key, self.model, self._client = api_key, model or DEFAULT_MODEL, client
        self.instructions, self.language = instructions, language

    def payload(self, request: str, project_names: list[str]) -> dict:
        """The whole request body: the system prompt, the user's request and the project names."""
        listing = json.dumps(sorted(project_names), ensure_ascii=False)
        return {
            "model": self.model,
            "max_tokens": 16000,
            "system": system_prompt(self.instructions, self.language),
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

    def ask(self, system: str, text: str, schema: dict) -> dict:
        """One answer in `schema`, for an agent's supervisor (the request body has the same shape as a draft's)."""
        client = self.client()
        try:
            response = client.messages.create(
                model=self.model, max_tokens=16000, system=system,
                output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema}},
                messages=[{"role": "user", "content": text}])
        except Exception as e:
            raise ProviderError(_api_error(e)) from None
        if getattr(response, "stop_reason", "") == "refusal":
            raise ProviderError("Claude declined to answer.")
        if getattr(response, "stop_reason", "") == "max_tokens":
            raise ProviderError("The supervisor's answer was too long and got cut off.")
        answer = next((b.text for b in response.content if getattr(b, "type", "") == "text"), "")
        try:
            data = json.loads(answer)
        except ValueError:
            raise ProviderError("The supervisor's answer wasn't the expected JSON.") from None
        if not isinstance(data, dict):
            raise ProviderError("The supervisor's answer wasn't the expected JSON.")
        return data


# ---------------------------------------------------------------------------- your subscriptions
# Claude Code and Codex drafting through their own command-line tools, signed in with the user's plan:
# no API key (API credentials in the environment are removed, see cli_env). Each draft is one
# non-interactive run, with no saved session, in an empty folder whose path holds no user name.
# Claude Code runs with no tools, no MCP servers and no settings files, so it can't read or change
# anything. Codex runs in its read-only sandbox: it can't change anything, and it is told to answer
# without running commands. terminALL passes in only the request, the user's own instructions and
# the project names; each tool adds its usual context of its own.
CLI_TIMEOUT = 240
CLI_DIRS = ("~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin")


def find_cli(name: str) -> str | None:
    """The tool on PATH, or in the folders its installers use (a Finder-launched app has a short PATH)."""
    found = shutil.which(name)
    if found:
        return found
    for folder in CLI_DIRS:
        path = os.path.join(os.path.expanduser(folder), name)
        if os.access(path, os.X_OK):
            return path
    return None


DRAFTS_DIR = os.path.join(tempfile.gettempdir(), "terminall-agent-drafts")
# what the drafting commands may read from the environment to bill an API account instead of the plan,
# or to reach another host: removed, so "your plan" stays true whatever the shell exported
CLI_ENV_DROP = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK",
                "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "OPENAI_API_KEY", "OPENAI_BASE_URL",
                "CODEX_API_KEY")


def work_dir() -> str:
    os.makedirs(DRAFTS_DIR, exist_ok=True)
    return DRAFTS_DIR


def is_draft_dir(path: str | None) -> bool:
    """Whether a session runs in the drafts folder: a draft in progress, not one of the user's sessions."""
    if not path:
        return False
    return os.path.realpath(path) == os.path.realpath(DRAFTS_DIR)


def cli_env() -> dict[str, str]:
    return {k: v for k, v in os.environ.items() if k not in CLI_ENV_DROP}


def _run(args: list[str], cwd: str, timeout: float) -> tuple[int, str, str]:
    try:
        r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                           env=cli_env())
    except subprocess.TimeoutExpired:
        return 124, "", "timed out"
    except OSError as e:
        return 127, "", str(e)
    return r.returncode, r.stdout, r.stderr


def cli_version(name: str, run=_run) -> str | None:
    path = find_cli(name)
    if not path:
        return None
    code, out, _ = run([path, "--version"], work_dir(), 10)
    if code != 0 or not out.strip():
        return None
    found = re.search(r"\d+\.\d+(?:\.\d+)?", out)
    return "v" + found.group(0) if found else "installed"


def _cli_problem(tool: str, code: int, text: str) -> str:
    """A safe message for a failed run (never the tool's output: it may repeat the request)."""
    low = (text or "").lower()
    if code == 124:
        return f"{tool} took longer than {CLI_TIMEOUT // 60} minutes — try again, or make the request smaller."
    if "not logged in" in low or "please log in" in low or "login" in low and "expired" in low or "unauthorized" in low:
        return f"{tool} isn't signed in. Run `{'claude' if tool == 'Claude Code' else 'codex login'}` in a terminal once."
    if "usage limit" in low or "rate limit" in low or "limit reached" in low:
        return f"Your {tool} plan's usage limit is reached — try again after it resets."
    return f"{tool} couldn't answer (exit code {code})."


class ClaudeCodeProvider:
    name = "claude-code"
    label = "Claude Code (your subscription)"

    def __init__(self, model: str = "", run=_run, instructions: str = "", language: str = "English"):
        self.model, self.run, self.instructions, self.language = model, run, instructions, language

    def args(self, binary: str, request: str, project_names: list[str]) -> list[str]:
        listing = json.dumps(sorted(project_names), ensure_ascii=False)
        args = [binary, "-p", f"Open projects: {listing}\n\nRequest:\n{request}",
                "--system-prompt", system_prompt(self.instructions, self.language), "--output-format", "json", "--json-schema", json.dumps(SCHEMA),
                "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "",
                "--disable-slash-commands"]
        return args + (["--model", self.model] if self.model else [])

    def plan(self, request: str, project_names: list[str]) -> Plan:
        binary = find_cli("claude")
        if not binary:
            raise ProviderError("Claude Code isn't installed (no `claude` command found).")
        code, out, err = self.run(self.args(binary, request, project_names), work_dir(), CLI_TIMEOUT)
        try:
            data = json.loads(out)
        except ValueError:
            data = None
        if code != 0 or not isinstance(data, dict) or data.get("is_error") or data.get("subtype") != "success":
            detail = (data.get("result") if isinstance(data, dict) else "") or err
            raise ProviderError(_cli_problem("Claude Code", code, str(detail)))
        result = data.get("structured_output")
        if not isinstance(result, dict):
            raise ProviderError("Claude Code didn't answer in the expected shape.")
        return Plan(result.get("tasks") or [], result.get("questions") or [])

    def ask_args(self, binary: str, system: str, text: str, schema: dict) -> list[str]:
        args = [binary, "-p", text, "--system-prompt", system, "--output-format", "json", "--json-schema", json.dumps(schema),
                "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "",
                "--disable-slash-commands"]
        return args + (["--model", self.model] if self.model else [])

    def ask(self, system: str, text: str, schema: dict) -> dict:
        """One answer in `schema`, for an agent's supervisor: the same locked-down run as a draft (no tools,
        no MCP servers, no settings files, no saved session)."""
        binary = find_cli("claude")
        if not binary:
            raise ProviderError("Claude Code isn't installed (no `claude` command found).")
        code, out, err = self.run(self.ask_args(binary, system, text, schema), work_dir(), CLI_TIMEOUT)
        try:
            data = json.loads(out)
        except ValueError:
            data = None
        if code != 0 or not isinstance(data, dict) or data.get("is_error") or data.get("subtype") != "success":
            detail = (data.get("result") if isinstance(data, dict) else "") or err
            raise ProviderError(_cli_problem("Claude Code", code, str(detail)))
        result = data.get("structured_output")
        if not isinstance(result, dict):
            raise ProviderError("Claude Code didn't answer in the expected shape.")
        return result


# Codex writes its schema and answer as files in the drafts folder: one Codex call at a time (a draft and an
# agent's supervisor could otherwise overwrite each other's files)
CODEX_FILES = threading.Lock()


class CodexProvider:
    name = "codex"
    label = "Codex (your subscription)"

    def __init__(self, run=_run, instructions: str = "", language: str = "English"):
        self.run, self.instructions, self.language = run, instructions, language

    def args(self, binary: str, folder: str, request: str, project_names: list[str]) -> list[str]:
        listing = json.dumps(sorted(project_names), ensure_ascii=False)
        prompt = (f"{system_prompt(self.instructions, self.language)}\n\nAnswer only with the JSON. Don't run commands or read files.\n\n"
                  f"Open projects: {listing}\n\nRequest:\n{request}")
        return [binary, "exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-C", folder,
                "--output-schema", os.path.join(folder, "schema.json"), "-o", os.path.join(folder, "answer.json"), prompt]

    def plan(self, request: str, project_names: list[str]) -> Plan:
        with CODEX_FILES:
            return self._plan(request, project_names)

    def _plan(self, request: str, project_names: list[str]) -> Plan:
        binary = find_cli("codex")
        if not binary:
            raise ProviderError("Codex isn't installed (no `codex` command found).")
        folder = work_dir()
        answer = os.path.join(folder, "answer.json")
        with open(os.path.join(folder, "schema.json"), "w") as fh:
            json.dump(SCHEMA, fh)
        if os.path.exists(answer):
            os.remove(answer)
        code, _, err = self.run(self.args(binary, folder, request, project_names), folder, CLI_TIMEOUT)
        if code != 0:
            raise ProviderError(_cli_problem("Codex", code, err))
        try:
            with open(answer) as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            raise ProviderError("Codex didn't answer in the expected shape.") from None
        if not isinstance(data, dict):
            raise ProviderError("Codex didn't answer in the expected shape.")
        return Plan(data.get("tasks") or [], data.get("questions") or [])

    def ask(self, system: str, text: str, schema: dict) -> dict:
        """One answer in `schema`, for an agent's supervisor: the same read-only, ephemeral run as a draft."""
        with CODEX_FILES:
            binary = find_cli("codex")
            if not binary:
                raise ProviderError("Codex isn't installed (no `codex` command found).")
            folder = work_dir()
            answer = os.path.join(folder, "answer.json")
            with open(os.path.join(folder, "schema.json"), "w") as fh:
                json.dump(schema, fh)
            if os.path.exists(answer):
                os.remove(answer)
            prompt = f"{system}\n\nAnswer only with the JSON. Don't run commands or read files.\n\n{text}"
            args = [binary, "exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-C", folder,
                    "--output-schema", os.path.join(folder, "schema.json"), "-o", answer, prompt]
            code, _, err = self.run(args, folder, CLI_TIMEOUT)
            if code != 0:
                raise ProviderError(_cli_problem("Codex", code, err))
            try:
                with open(answer) as fh:
                    data = json.load(fh)
            except (OSError, ValueError):
                raise ProviderError("Codex didn't answer in the expected shape.") from None
        if not isinstance(data, dict):
            raise ProviderError("Codex didn't answer in the expected shape.")
        return data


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
    tasks, kept = [], {}          # kept: the provider's position of a task -> its position here
    for i, t in enumerate(plan.tasks[:MAX_TASKS] if isinstance(plan.tasks, list) else []):
        if not isinstance(t, dict) or not text(t.get("goal")).strip():
            continue
        after = t.get("after")
        # a step may only wait for an earlier task that was kept; anything else is no step at all
        after = kept.get(after, -1) if isinstance(after, int) and not isinstance(after, bool) and 0 <= after < i else -1
        kept[i] = len(tasks)
        tasks.append({
            "agent": t.get("agent") if t.get("agent") in ("claude", "codex") else "any", "after": after,
            "project": names.get(text(t.get("project")).casefold(), text(t.get("project"))),
            "goal": text(t.get("goal")), "changes": items(t.get("changes")),
            "constraints": items(t.get("constraints")), "acceptance": items(t.get("acceptance")),
            "assumptions": items(t.get("assumptions")), "source": text(t.get("source")),
        })
    questions = [q for q in plan.questions if isinstance(q, str)][:MAX_TASKS] if isinstance(plan.questions, list) else []
    return Plan(tasks, questions)
