"""Drafting through the user's own plan: the official claude and codex commands, run with fakes here."""
import json
import os

import pytest

from terminall.agent import providers
from terminall.agent.providers import ClaudeCodeProvider, CodexProvider, ProviderError, system_prompt
from terminall.desktop.settings import MAX_INSTRUCTIONS, clean_agent

TASKS = {"tasks": [{"project": "api", "goal": "Add a rate limiter", "changes": [], "constraints": [], "acceptance": [],
                    "assumptions": [], "source": "rate limiter"}], "questions": []}


@pytest.fixture(autouse=True)
def tools(monkeypatch):
    monkeypatch.setattr(providers, "find_cli", lambda name: f"/opt/fake/{name}")


def test_claude_code_runs_without_tools_settings_or_a_saved_session():
    calls = []

    def run(args, cwd, timeout):
        calls.append((args, cwd))
        return 0, json.dumps({"type": "result", "subtype": "success", "is_error": False, "structured_output": TASKS}), ""

    plan = ClaudeCodeProvider(run=run, instructions="Add tests.").plan("Add a rate limiter to api", ["api", "web"])
    assert [t["project"] for t in plan.tasks] == ["api"]
    (args, cwd), = calls
    assert args[0] == "/opt/fake/claude" and args[1] == "-p"
    for flag, value in (("--tools", ""), ("--setting-sources", ""), ("--output-format", "json")):
        assert args[args.index(flag) + 1] == value
    assert {"--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"} <= set(args)
    assert args[args.index("--system-prompt") + 1].endswith("Add tests.")
    assert os.path.expanduser("~") not in cwd and os.path.expanduser("~") not in " ".join(args)


def test_a_failed_claude_code_run_gives_a_safe_message():
    def run(args, cwd, timeout):
        return 1, json.dumps({"type": "result", "subtype": "error", "is_error": True,
                              "result": "Not logged in. Please log in: Add a rate limiter"}), ""

    with pytest.raises(ProviderError) as e:
        ClaudeCodeProvider(run=run).plan("Add a rate limiter", ["api"])
    assert "isn't signed in" in str(e.value) and "rate limiter" not in str(e.value)


def test_codex_answers_through_its_output_file_in_a_read_only_sandbox():
    seen = []

    def run(args, cwd, timeout):
        seen.append(args)
        assert json.load(open(args[args.index("--output-schema") + 1])) == providers.SCHEMA
        with open(args[args.index("-o") + 1], "w") as fh:
            json.dump(TASKS, fh)
        return 0, "", ""

    plan = CodexProvider(run=run).plan("Add a rate limiter", ["api"])
    assert plan.tasks[0]["goal"] == "Add a rate limiter"
    args = seen[0]
    assert args[:2] == ["/opt/fake/codex", "exec"]
    assert args[args.index("--sandbox") + 1] == "read-only" and "--ephemeral" in args


def test_codex_without_an_answer_is_an_error():
    with pytest.raises(ProviderError, match="limit"):
        CodexProvider(run=lambda a, c, t: (1, "", "You've hit your usage limit")).plan("x", ["api"])
    with pytest.raises(ProviderError, match="expected shape"):
        CodexProvider(run=lambda a, c, t: (0, "", "")).plan("x", ["api"])


def test_a_missing_tool_is_named(monkeypatch):
    monkeypatch.setattr(providers, "find_cli", lambda name: None)
    with pytest.raises(ProviderError, match="isn't installed"):
        ClaudeCodeProvider().plan("x", ["api"])
    assert providers.cli_version("codex") is None


def test_versions_are_shown_short(monkeypatch):
    assert providers.cli_version("claude", run=lambda a, c, t: (0, "2.1.333 (Claude Code)\n", "")) == "v2.1.333"
    assert providers.cli_version("codex", run=lambda a, c, t: (0, "codex-cli 0.173.0\n", "")) == "v0.173.0"


def test_standing_instructions():
    assert system_prompt("") == providers.SYSTEM + "\n" + providers.language_line("English")
    assert system_prompt("  Keep comments in English. ").endswith("\nKeep comments in English.")
    out, problems = clean_agent({"instructions": "x" * (MAX_INSTRUCTIONS + 5)})
    assert len(out["instructions"]) == MAX_INSTRUCTIONS and problems
    assert clean_agent({"instructions": 3}) == ({**clean_agent({})[0]}, ["agent.instructions: not text — left empty"])


def test_api_credentials_in_the_shell_are_not_passed_on(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-x")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-x")
    monkeypatch.setenv("HOME_HINT", "kept")
    env = providers.cli_env()
    assert "ANTHROPIC_API_KEY" not in env and "OPENAI_API_KEY" not in env and env["HOME_HINT"] == "kept"


def test_a_draft_in_progress_is_not_a_session(tmp_path):
    from terminall.store import Store
    from conftest import FakeGateway
    claude = tmp_path / "claude"
    (claude / "sessions").mkdir(parents=True)
    (claude / "projects").mkdir()
    for n, cwd in ((1, providers.DRAFTS_DIR), (2, str(tmp_path))):
        (claude / "sessions" / f"{os.getpid() + n}.json").write_text(json.dumps({"pid": os.getpid(), "sessionId": f"s{n}", "cwd": cwd}))
    gw = FakeGateway()
    store = Store(gw, claude_dir=str(claude), own_tty="ttys009")
    store.refresh()
    assert [s.sid for s in store.sessions] == ["s2"]


def test_tasks_are_drafted_in_english_unless_another_language_is_chosen():
    assert system_prompt().endswith("Write every task in English, whatever language the request is written in.")
    assert "Write every task in Turkish" in system_prompt("", "Turkish")
    assert "in the language the request is written in" in system_prompt("", "same")
    assert "in English" in system_prompt("", "Klingon")                                  # unknown: the default
    assert clean_agent({})[0]["language"] == "English"                                  # older settings files
    assert clean_agent({"language": "Turkish"})[0]["language"] == "Turkish"
    assert clean_agent({"language": "Klingon"}) == (clean_agent({})[0], ["agent.language: unknown language — drafting in English"])
    args = ClaudeCodeProvider(language="Turkish").args("/x/claude", "istek", ["api"])
    assert "Write every task in Turkish" in args[args.index("--system-prompt") + 1]


def test_the_rules_line_ends_every_prompt_and_can_be_cleared():
    from terminall.agent import drafts
    from terminall.desktop.settings import DEFAULT_RULES
    card = drafts.new_card("api", "Add a rate limiter", ["Limit /login"])
    plain = card.prompt()
    card.rules = DEFAULT_RULES
    assert card.prompt() == f"{plain} Rules: {DEFAULT_RULES}"
    assert "single English sentence" in DEFAULT_RULES and "Co-Authored-By" in DEFAULT_RULES
    assert clean_agent({})[0]["rules"] == DEFAULT_RULES                      # older settings files get it
    assert "new branch for each development" in DEFAULT_RULES


def test_unedited_old_default_rules_move_to_the_current_default_and_edited_ones_stay():
    from terminall.desktop.settings import DEFAULT_RULES, OLD_DEFAULT_RULES, clean_agent
    assert clean_agent({"rules": OLD_DEFAULT_RULES[0]})[0]["rules"] == DEFAULT_RULES
    edited = OLD_DEFAULT_RULES[0] + " Run the tests first."
    assert clean_agent({"rules": edited})[0]["rules"] == edited
    assert clean_agent({"rules": ""})[0]["rules"] == ""                     # cleared on purpose stays cleared
    assert clean_agent({"rules": ""})[0]["rules"] == ""                      # cleared: nothing is added
    assert clean_agent({"rules": "Run the tests.\nThen stop."})[0]["rules"] == "Run the tests. Then stop."
