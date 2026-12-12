"""Agents: a supervisor that works towards a goal through the simulated sessions of test_agent.py (Claude Code
in "terminall", Codex in "paperbell"), round by round, in the "terminall-agents/1" format. Every keystroke is
recorded; nothing reaches a real terminal, and no real supervisor is asked."""
import json
import time

import pytest

from terminall.agent import missions, protocol
from terminall.agent.drafts import AWAITING, BLOCKED, DELIVERED, NEEDS_INPUT
from terminall.agent.inbox import Inbox
from terminall.agent.providers import ClaudeCodeProvider, CodexProvider, ProviderError
from terminall.agent.supervisor import Agents, ScriptedSupervisor
from terminall.store import Store

from test_agent import CLAUDE_SID, World, claude_answers, codex_answers


def report(status="done", summary="All done", **extra):
    body = dict({"status": status, "summary": summary, "changes": [], "checks": [], "questions": []}, **extra)
    return f"Here is what I did.\n\n{protocol.REPORT_OPEN}{json.dumps(body)}{protocol.REPORT_CLOSE}"


class Supervisor:
    """Answers with the decisions a test gives it, in order, and keeps what it was asked."""
    label = "Test supervisor"

    def __init__(self, *decisions):
        self.decisions = list(decisions)
        self.asked: list[dict] = []

    def ask(self, system, text, schema):
        assert schema in (protocol.DECISION_SCHEMA, protocol.AGENT_DRAFT_SCHEMA)
        self.asked.append(json.loads(text) if schema is protocol.DECISION_SCHEMA else text)
        d = self.decisions.pop(0)
        if isinstance(d, Exception):
            raise d
        return d


def decision(action, task=None, question="", summary="", criteria=None):
    blank = {"project": "", "agent": "any", "goal": "", "changes": [], "constraints": [], "acceptance": []}
    return {"action": action, "assessment": "", "criteria": criteria or [], "task": dict(blank, **(task or {})),
            "question": question, "summary": summary}


def send(project="terminall", agent="claude", goal="Add a command palette"):
    return decision("send", {"project": project, "agent": agent, "goal": goal, "changes": ["Open it with ⌘K"],
                             "acceptance": ["Tests pass"]})


FORM = {"name": "Palette", "role": "A careful engineer", "goal": "Ship a command palette in terminall",
        "criteria": "The palette opens with ⌘K\nTests pass", "constraints": ["Don't touch the TUI"], "agents": ["claude"],
        "mode": "ask", "rounds": 3}


@pytest.fixture
def world(tmp_path, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    return World(tmp_path, monkeypatch)


def setup(world, supervisor=None, inbox=None, **form):
    chat = world.chat(rules="Commit in one sentence.", inbox=inbox)
    sup = supervisor or ScriptedSupervisor()
    agents = Agents(chat, lambda: sup)
    data = dict(FORM, projects=[world.roots["terminall"]])
    data.update(form)
    r = agents.create(data)
    assert r.get("ok"), r
    return chat, agents, agents.find(r["id"])


def run(agents):
    """One refresh: the supervisor calls it starts are run at once; returns the cards to send."""
    think, send = agents.tick()
    for mid, token in think:
        agents.think(mid, token)
    return send


# ---------------------------------------------------------------- the format
def test_a_report_is_read_from_the_last_block_of_an_answer():
    echoed = f"Your task said: end with {protocol.REPORT_OPEN}{{...}}{protocol.REPORT_CLOSE}. "
    r = protocol.parse_report(echoed + report("partial", "Half of it", changes=["a.py"], checks=["pytest: 3 passed"]))
    assert (r["status"], r["summary"], r["changes"], r["checks"], r["found"]) == (
        "partial", "Half of it", ["a.py"], ["pytest: 3 passed"], True)
    fenced = f"{protocol.REPORT_OPEN}\n```json\n{json.dumps({'status': 'done', 'summary': 'ok'})}\n```\n{protocol.REPORT_CLOSE}"
    assert protocol.parse_report(fenced)["status"] == "done"


def test_a_text_too_long_for_the_log_says_it_was_cut():
    r = protocol.parse_report(report("done", "word " * 400, changes=["x" * 1500]))
    assert len(r["summary"]) == protocol.MAX_FIELD and r["summary"].endswith("…")
    assert len(r["changes"][0]) == protocol.MAX_FIELD and r["changes"][0].endswith("…")
    assert protocol.parse_report(report("done", "Short"))["summary"] == "Short"          # nothing added when it fits


@pytest.mark.parametrize("answer", ["I did it, all good.", f"{protocol.REPORT_OPEN}not json{protocol.REPORT_CLOSE}",
                                    f"{protocol.REPORT_OPEN}{json.dumps({'status': 'great'})}{protocol.REPORT_CLOSE}",
                                    f"{protocol.REPORT_OPEN}[1]{protocol.REPORT_CLOSE}"])
def test_an_answer_without_a_readable_report_is_never_done(answer):
    r = protocol.parse_report(answer)
    assert r["status"] == protocol.UNKNOWN and r["problem"]
    assert r["summary"]                                  # the supervisor still sees what the worker said


def test_a_decision_is_checked_against_the_agents_limits():
    ok, why = protocol.validate_decision(send(project="Terminall", agent="any"), ["terminall"], ["claude"])
    assert why == "" and ok["task"]["project"] == "terminall" and ok["task"]["agent"] == "claude"
    assert protocol.validate_decision(send(project="secrets"), ["terminall"], ["claude"])[1].startswith(
        "The supervisor asked to send a task to “secrets”")
    assert "may not use" in protocol.validate_decision(send(agent="codex"), ["terminall"], ["claude"])[1]
    assert "without a goal" in protocol.validate_decision(send(goal=" "), ["terminall"], ["claude"])[1]
    unmet = decision("done", criteria=[{"criterion": "Tests pass", "met": False, "evidence": ""}])
    assert "aren't met" in protocol.validate_decision(unmet, ["terminall"], ["claude"])[1]
    assert "no question" in protocol.validate_decision(decision("ask"), ["terminall"], ["claude"])[1]
    assert "no known action" in protocol.validate_decision({"action": "rm -rf"}, ["terminall"], ["claude"])[1]


def test_every_message_is_an_envelope_in_one_format():
    e = protocol.envelope(protocol.NOTE, protocol.YOU, protocol.SUPERVISOR, 2, {"text": "hi"}, at=5.0)
    assert e == {"protocol": "terminall-agents/1", "type": "note", "from": "you", "to": "supervisor", "round": 2,
                 "at": 5.0, "body": {"text": "hi"}}
    assert protocol.is_envelope(e) and not protocol.is_envelope(dict(e, protocol="other/1"))
    assert "\n" not in protocol.REPORT_INSTRUCTION      # typed into a session: one line


# ---------------------------------------------------------------- creating one
def test_an_agent_needs_an_ai_supervisor_and_a_complete_form(world):
    chat = world.chat()
    assert Agents(chat, lambda: None).create(dict(FORM, projects=[world.roots["terminall"]]))["error"].startswith(
        "An agent needs an AI supervisor")
    agents = Agents(chat, ScriptedSupervisor)
    for change, problem in [({"name": ""}, "name"), ({"goal": " "}, "goal"), ({"criteria": ""}, "success criterion"),
                            ({"projects": ["/not/open"]}, "open project"), ({"agents": ["gpt"]}, "workers")]:
        data = dict(FORM, projects=[world.roots["terminall"]])
        data.update(change)
        assert problem in agents.create(data)["error"]
    assert chat.missions == [] and chat.cards == []


# ---------------------------------------------------------------- each step approved by you
def test_each_step_waits_for_approval_and_the_report_feeds_the_next_round(world):
    sup = Supervisor(send(), decision("done", summary="Shipped", criteria=[
        {"criterion": "The palette opens with ⌘K", "met": True, "evidence": "the report says it was added"},
        {"criterion": "Tests pass", "met": True, "evidence": "the report says 3 passed"}]))
    chat, agents, m = setup(world, sup)
    assert run(agents) == [] and m.state == missions.APPROVAL and m.round == 1
    card = chat.find(m.card)
    assert card.owner == m.id and card.state == AWAITING and card.target.agent == "claude"
    prompt = card.prompt()
    assert prompt.endswith(" " + protocol.REPORT_INSTRUCTION + " Rules: Commit in one sentence.")
    assert world.gateway.calls == []                                    # nothing typed before your approval
    assert sup.asked[0]["agent"]["projects"] == ["terminall"] and world.roots["terminall"] not in json.dumps(sup.asked)

    ok, _, c = chat.approve(card.id, shown=(prompt, card.target.sid))
    assert ok and chat.send(c) == DELIVERED
    world.store.refresh()
    assert run(agents) == [] and m.state == missions.STEP                # the worker is still on it
    claude_answers(world, report("done", "Palette added", checks=["pytest: 3 passed"]))
    world.store.refresh()
    run(agents)
    assert m.state == missions.DONE and m.note == "Shipped" and m.finished
    kinds = [(x["type"], x["from"], x["to"]) for x in m.messages]
    assert kinds == [("note", "terminall", "supervisor"), ("decision", "supervisor", "terminall"),
                     ("brief", "supervisor", "worker"), ("report", "worker", "supervisor"),
                     ("decision", "supervisor", "terminall")]
    r = m.messages[3]["body"]
    assert (r["status"], r["checks"], r["project"]) == ("done", ["pytest: 3 passed"], "terminall")
    assert sup.asked[1]["messages"][-1]["body"]["summary"] == "Palette added"     # the supervisor read it
    assert all(x["protocol"] == protocol.PROTOCOL for x in m.messages)


def test_a_step_waiting_for_approval_can_be_written_again_from_your_reply(world):
    sup = Supervisor(send(goal="First idea"), send(goal="Better idea"))
    chat, agents, m = setup(world, sup)
    run(agents)
    first = m.card
    assert agents.reply(m.id, "Make it smaller")["ok"] and m.state == missions.PLANNING
    assert chat.find(first) is None                                      # the unsent step is gone
    run(agents)
    assert chat.find(m.card).goal == "Better idea" and m.round == 2
    notes = [x["body"]["text"] for x in sup.asked[1]["messages"] if x["type"] == "note"]
    assert notes[-1] == "Make it smaller" and "was not sent" in notes[-2]
    assert world.gateway.calls == []


def test_an_agents_step_is_removed_through_the_agent_only(world):
    chat, agents, m = setup(world, Supervisor(send()))
    run(agents)
    assert "step of an agent" in chat.remove(m.card)["error"]
    view = next(c for c in chat.view()["cards"] if c["id"] == m.card)
    assert view["owner"] == m.id and view["round"] == 1 and not view["removable"]


# ---------------------------------------------------------------- on its own, within limits
def test_an_agent_on_its_own_sends_each_step_and_stops_at_its_round_limit(world):
    chat, agents, m = setup(world, ScriptedSupervisor(), mode="auto", rounds=2)
    sent = run(agents)                                     # round 1 is planned ...
    assert sent == [] and m.state == missions.STEP
    sent = run(agents)                                     # ... then approved without asking
    assert agents.take_notices() == []                     # nothing to tell you: it wasn't waiting for you
    assert [c.id for c in sent] == [m.card] and chat.send(sent[0]) == DELIVERED
    claude_answers(world, report("partial", "Half of it"))
    world.store.refresh()
    run(agents)                                            # the report is read, round 2 is planned
    assert m.round == 2 and m.state == missions.STEP
    sent = run(agents)
    assert chat.send(sent[0]) == DELIVERED
    claude_answers(world, report("partial", "Most of it"))
    world.store.refresh()
    run(agents)
    assert m.state == missions.NEEDS_YOU and "used its 2 rounds" in m.note and m.round == 2
    assert run(agents) == [] and m.state == missions.NEEDS_YOU          # it waits for you
    assert agents.reply(m.id, "")["ok"] and m.limit == 4
    run(agents)
    assert m.round == 3


def test_an_answer_without_a_report_is_followed_up_not_taken_for_done(world):
    chat, agents, m = setup(world, ScriptedSupervisor(), mode="auto")
    run(agents)
    chat.send(run(agents)[0])
    claude_answers(world, "I think it's fine.")
    world.store.refresh()
    run(agents)
    assert m.messages[-3]["body"]["status"] == protocol.UNKNOWN and m.state != missions.DONE
    assert m.round == 2 and chat.find(m.card).goal.startswith("Finish what is left")


def test_a_decision_outside_the_agents_projects_is_refused(world):
    chat, agents, m = setup(world, Supervisor(send(project="paperbell")))
    run(agents)
    assert m.state == missions.NEEDS_YOU and "isn't one of this agent's projects" in m.note
    assert [c for c in chat.cards if c.owner] == [] and world.gateway.calls == []
    assert m.messages[-1]["body"]["text"].startswith("Your last answer was refused")


def test_a_supervisor_error_waits_for_you_and_a_reply_asks_again(world):
    chat, agents, m = setup(world, Supervisor(ProviderError("Claude Code isn't signed in."), send()))
    run(agents)
    assert m.state == missions.NEEDS_YOU and m.note.startswith("Claude Code isn't signed in.")
    assert run(agents) == [] and m.state == missions.NEEDS_YOU
    agents.reply(m.id, "")
    run(agents)
    assert m.state == missions.APPROVAL and m.round == 1


# ---------------------------------------------------------------- when a step doesn't go through
def test_a_blocked_step_waits_for_you_and_a_retry_carries_on(world):
    chat, agents, m = setup(world, Supervisor(send()))
    run(agents)
    card = chat.find(m.card)
    world.set_claude_status("busy")
    world.store.refresh()
    ok, _, c = chat.approve(card.id)
    assert ok and chat.send(c) == BLOCKED
    run(agents)
    assert m.state == missions.NEEDS_YOU and "didn't go through" in m.note
    world.set_claude_status("idle")
    world.store.refresh()
    ok, _, c = chat.approve(card.id)
    assert ok and chat.send(c) == DELIVERED
    world.store.refresh()
    run(agents)
    assert m.state == missions.STEP


def test_an_interrupted_step_is_never_read_as_a_report(world):
    chat, agents, m = setup(world, Supervisor(send(), send(goal="Try again, smaller")))
    run(agents)
    card = chat.find(m.card)
    ok, _, c = chat.approve(card.id)
    chat.send(c)
    claude_answers(world, report("done", "x"), interrupted=True)
    world.store.refresh()
    run(agents)
    assert m.state == missions.NEEDS_YOU and "interrupted" in m.note
    assert not [x for x in m.messages if x["type"] == "report"]
    assert agents.reply(m.id, "Go on with a smaller step")["ok"]
    run(agents)
    assert m.round == 2 and chat.find(m.card).goal == "Try again, smaller"


# ---------------------------------------------------------------- stopping, pausing, restarting
def test_stopping_takes_an_unsent_step_off_and_a_late_supervisor_answer_changes_nothing(world):
    chat, agents, m = setup(world, Supervisor(send()))
    think, _ = agents.tick()
    assert agents.stop(m.id)["ok"] and m.state == missions.STOPPED
    for mid, token in think:
        assert agents.think(mid, token) == ""
    assert [c for c in chat.cards if c.owner] == [] and m.state == missions.STOPPED
    assert agents.remove(m.id)["ok"] and chat.missions == []


def test_a_paused_agent_starts_nothing(world):
    chat, agents, m = setup(world, Supervisor(send()))
    agents.pause(m.id, True)
    assert agents.tick() == ([], []) and m.state == missions.PLANNING
    agents.pause(m.id, False)
    run(agents)
    assert m.state == missions.APPROVAL


def test_after_a_restart_an_agent_comes_back_paused_with_its_log(world, tmp_path):
    inbox = tmp_path / "agent-inbox.json"
    chat, agents, m = setup(world, ScriptedSupervisor(), inbox=Inbox(str(inbox)), mode="auto")
    run(agents)
    saved = json.loads(inbox.read_text())
    assert saved["missions"][0]["id"] == m.id and saved["missions"][0]["mode"] == "auto"
    again = world.chat(inbox=Inbox(str(inbox)))
    restored = again.missions[0]
    assert restored.paused and restored.note.startswith("terminALL restarted")
    assert [x["type"] for x in restored.messages] == [x["type"] for x in m.messages]
    assert again.find(restored.card).owner == restored.id                # its step is kept
    agents2 = Agents(again, ScriptedSupervisor)
    assert agents2.tick() == ([], []) and world.gateway.calls == []      # nothing goes on by itself
    agents2.pause(restored.id, False)
    assert [c.id for c in run(agents2)] == [restored.card]
    assert missions.new_mission(dict(FORM, projects=[world.roots["terminall"]]),
                                {world.roots["terminall"]: "terminall"})[0].id != restored.id


def test_a_mission_record_that_cant_be_read_is_left_out(world, tmp_path):
    inbox = tmp_path / "agent-inbox.json"
    inbox.write_text(json.dumps({"version": 1, "cards": [], "requests": [],
                                 "missions": [{"id": 3}, {"id": "agent-4", "goal": "g", "state": "weird",
                                                          "rounds": True, "messages": [{"type": "x"}]}]}))
    box = Inbox(str(inbox))
    chat = world.chat(inbox=box)
    assert [m.id for m in chat.missions] == ["agent-4"] and chat.missions[0].state == missions.NEEDS_YOU
    assert chat.missions[0].rounds == missions.ROUNDS and chat.missions[0].messages == []
    assert any("1 saved agent(s)" in p for p in box.problems)


# ---------------------------------------------------------------- the view
def test_the_view_shows_the_log_in_its_raw_format_and_what_you_can_do(world):
    chat, agents, m = setup(world, Supervisor(send()))
    run(agents)
    v = agents.view()[0]
    assert (v["state"], v["round"], v["card"], v["canReply"], v["removable"]) == (missions.APPROVAL, 1, m.card, True, True)
    assert json.loads(v["messages"][-1]["raw"])["protocol"] == protocol.PROTOCOL
    ok, _, c = chat.approve(m.card)
    c.state = "sending"
    v = agents.view()[0]
    assert not v["canReply"] and not v["removable"]


# ---------------------------------------------------------------- the supervisors behind it
def test_claude_code_supervises_with_the_same_locked_down_run_as_a_draft(monkeypatch):
    from terminall.agent import providers
    monkeypatch.setattr(providers, "find_cli", lambda name: "/bin/claude")
    seen = {}

    def fake(args, cwd, timeout):
        seen["args"] = args
        return 0, json.dumps({"subtype": "success", "structured_output": decision("ask", question="Which one?")}), ""
    p = ClaudeCodeProvider(run=fake)
    assert p.ask("SYSTEM", "INPUT", protocol.DECISION_SCHEMA)["question"] == "Which one?"
    a = seen["args"]
    assert a[a.index("-p") + 1] == "INPUT" and a[a.index("--system-prompt") + 1] == "SYSTEM"
    assert a[a.index("--tools") + 1] == "" and "--no-session-persistence" in a and "--strict-mcp-config" in a
    with pytest.raises(ProviderError):
        ClaudeCodeProvider(run=lambda *a: (1, "", "not logged in")).ask("S", "I", protocol.DECISION_SCHEMA)


def test_codex_supervises_read_only_one_call_at_a_time(monkeypatch, tmp_path):
    from terminall.agent import providers
    monkeypatch.setattr(providers, "find_cli", lambda name: "/bin/codex")
    monkeypatch.setattr(providers, "DRAFTS_DIR", str(tmp_path))

    def fake(args, cwd, timeout):
        assert providers.CODEX_FILES.locked()
        assert args[args.index("--sandbox") + 1] == "read-only" and "--ephemeral" in args
        with open(args[args.index("-o") + 1], "w") as fh:
            json.dump(decision("fail", summary="No way"), fh)
        return 0, "", ""
    assert CodexProvider(run=fake).ask("S", "I", protocol.DECISION_SCHEMA)["summary"] == "No way"


def test_the_demo_supervisor_finishes_a_goal_with_the_demo_sessions(world):
    chat, agents, m = setup(world, ScriptedSupervisor())
    run(agents)
    ok, _, c = chat.approve(m.card)
    chat.send(c)
    from terminall.demo import sim_report
    claude_answers(world, "Done (demo)." + sim_report(c.sent_text, "Made the requested change (demo)."))
    world.store.refresh()
    run(agents)
    assert m.state == missions.DONE and m.note == "Made the requested change (demo)."
    assert sim_report("no agent here", "x") == ""


def test_codex_worker_reports_are_read_the_same_way(world):
    chat, agents, m = setup(world, Supervisor(send(project="paperbell", agent="codex"), decision("ask", question="Ok?")),
                            projects=[world.roots["paperbell"]], agents=["codex"])
    run(agents)
    card = chat.find(m.card)
    assert card.target.agent == "codex" and card.state == AWAITING
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == DELIVERED
    codex_answers(world, report("blocked", "Needs a key", questions=["Which API key?"]))
    world.store.refresh()
    run(agents)
    r = next(x for x in m.messages if x["type"] == "report")["body"]
    assert (r["status"], r["questions"], r["worker"]) == ("blocked", ["Which API key?"], card.target.name)
    assert m.state == missions.NEEDS_YOU and m.note == "The agent asks: Ok?"


def test_a_step_for_a_project_that_closed_waits_for_you(world):
    chat, agents, m = setup(world, Supervisor(send(project="paperbell", agent="codex")),
                            projects=[world.roots["paperbell"]], agents=["codex"])
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    run(agents)
    card = chat.find(m.card)
    assert card.state == NEEDS_INPUT and m.state == missions.APPROVAL and world.gateway.calls == []


def test_done_needs_every_one_of_the_agents_own_criteria_met():
    required = ["The palette opens with ⌘K", "Tests pass"]
    one = decision("done", criteria=[{"criterion": "Tests pass", "met": True, "evidence": "3 passed"}])
    d, why = protocol.validate_decision(one, ["terminall"], ["claude"], required)
    assert d is None and "“The palette opens with ⌘K”" in why
    assert protocol.validate_decision(decision("done"), ["terminall"], ["claude"], required)[0] is None
    both = decision("done", criteria=[{"criterion": "the palette opens with  ⌘K", "met": True, "evidence": "seen"},
                                      {"criterion": "Tests pass", "met": True, "evidence": "3 passed"}])
    assert protocol.validate_decision(both, ["terminall"], ["claude"], required)[1] == ""


def test_a_step_you_edited_is_told_to_the_supervisor_as_it_was_sent(world):
    sup = Supervisor(send(), decision("ask", question="Next?"))
    chat, agents, m = setup(world, sup)
    run(agents)
    chat.edit(m.card, {"goal": "Add a smaller palette"})
    ok, _, c = chat.approve(m.card)
    chat.send(c)
    claude_answers(world, report("done", "Added a smaller one"))
    world.store.refresh()
    run(agents)
    note = sup.asked[1]["messages"][-2]
    assert note["type"] == "note" and note["from"] == "you" and note["body"]["sent"]["goal"] == "Add a smaller palette"
    assert sup.asked[1]["messages"][-1]["type"] == "report"


# ---------------------------------------------------------------- an agent described in your own words
def test_a_description_fills_in_the_form_and_creates_nothing(world):
    chat = world.chat()
    agents = Agents(chat, ScriptedSupervisor)
    r = agents.describe("Make the paperbell export faster with Codex. Done when the benchmark is under 2s and "
                        "tests pass. Don't change the file format.", "r1")
    assert r["ok"] and agents.described["r1"] is r and chat.missions == [] and world.gateway.calls == []
    f = r["form"]
    assert f["projects"] == [world.roots["paperbell"]] and f["agents"] == ["codex"] and f["rounds"] == 6
    assert f["criteria"] == ["the benchmark is under 2s", "tests pass"]
    assert f["constraints"] == ["Don't change the file format"] and "export faster" in f["goal"]
    created = agents.create(dict(f, mode="ask"))                       # the filled-in form creates as it is
    assert created["ok"] and chat.missions[0].criteria == f["criteria"]


def test_a_description_sends_only_itself_and_the_project_names(world):
    sup = Supervisor({"name": "Speed", "role": "", "goal": "Faster export", "criteria": ["Under 2s"],
                      "constraints": [], "projects": ["paperbell", "secret-repo"], "agents": [], "rounds": 99,
                      "questions": []})
    seen = {}

    def ask(system, text, schema):
        seen.update(system=system, text=text, schema=schema)
        return sup.decisions[0]
    sup.ask = ask
    agents = Agents(world.chat(), lambda: sup)
    r = agents.describe("Make paperbell's export faster", "r2")
    assert seen["schema"] is protocol.AGENT_DRAFT_SCHEMA and seen["text"].endswith("Description:\nMake paperbell's export faster")
    assert seen["text"].startswith('Open projects: ["paperbell", "terminall"]') and world.roots["paperbell"] not in seen["text"]
    assert r["form"]["agents"] == ["claude", "codex"] and r["form"]["rounds"] == 6        # none named: both; 99: the default
    assert r["questions"] == ["“secret-repo” isn't an open project — open a session there, or choose another."]


def test_a_description_that_cant_be_filled_in_says_why(world):
    agents = Agents(world.chat(), lambda: Supervisor(ProviderError("Codex isn't signed in.")))
    assert agents.describe("anything", "r3")["error"] == "Codex isn't signed in."
    no_goal = Agents(world.chat(), lambda: Supervisor({"name": "x", "goal": " "}))
    assert no_goal.describe("anything", "r4")["error"].startswith("The description didn't give the agent a goal")
    assert Agents(world.chat(), lambda: None).describe("x", "r5")["error"].startswith("An agent needs an AI supervisor")
    assert Agents(world.chat(), ScriptedSupervisor).describe("   ", "r6")["error"] == "Describe the agent first."


# ---------------------------------------------------------------- a product manager and its three sub-agents
CLAUDE2_SID = "22222222-2222-4222-8222-222222222222"


class PMWorld(World):
    """One project, terminall, with a Codex session (ttys002) and two Claude Code sessions (ttys001, ttys003)."""

    def __init__(self, tmp_path, monkeypatch):
        super().__init__(tmp_path, monkeypatch)
        from terminall import store as store_module
        from test_codex_rollout import line as rollout_line
        from conftest import user
        root = self.roots["terminall"]
        lines = self.rollout.read_text().splitlines()
        lines[0] = rollout_line(0, "session_meta", {"id": "00000000-0000-7000-8000-0000000000c1", "cwd": root,
                                                    "history_mode": "paginated"})
        self.rollout.write_text("\n".join(lines) + "\n")
        monkeypatch.setattr(store_module, "working_dirs", lambda pids: {5100: root})
        monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("ttys001", "claude"), 4343: ("ttys003", "claude")})
        self.claude2 = self.claude_transcript.parent / f"{CLAUDE2_SID}.jsonl"
        self.claude2.write_text(user(time.time() - 600, "Other work") + "\n")
        (self.session_file.parent / "4343.json").write_text(json.dumps(dict(
            pid=4343, sessionId=CLAUDE2_SID, cwd=root, name="terminall-8", status="idle",
            startedAt=int((time.time() - 800) * 1000), statusUpdatedAt=int(time.time() * 1000))))
        g = self.gateway
        g.input["ttys003"], g.menu["ttys003"], g.front["ttys003"] = "", False, True
        screen = g.read_screen
        g.read_screen = lambda tty: (f"⏺ Done.\n\n─────\n❯ {g.input[tty]}\n─────\n  ⏵⏵ auto mode on" if tty == "ttys003"
                                     else screen(tty))
        record = self.record

        def record_any(tty, text):
            if tty != "ttys003":
                return record(tty, text)
            self.recorded.setdefault(tty, []).append(text)
            with open(self.claude2, "a") as fh:
                fh.write(user(time.time(), text) + "\n")
        self.record = record_any
        # a fresh store: the first one has already read where the Codex session works
        self.store = Store(g, claude_dir=str(tmp_path / "claude"), own_tty="ttys009", codex_home=str(tmp_path / "codex"))
        self.store.refresh()

    def answer(self, tty, text):
        """The session in `tty` answers the step it was sent."""
        if tty == "ttys002":
            codex_answers(self, text)
        else:
            from conftest import assistant
            with open(self.claude_transcript if tty == "ttys001" else self.claude2, "a") as fh:
                fh.write(assistant(time.time(), f"msg-{time.time()}", [{"type": "text", "text": text}], stop="end_turn") + "\n")
        self.store.refresh()


@pytest.fixture
def pm(tmp_path, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    return PMWorld(tmp_path, monkeypatch)


PM_FORM = {"kind": "product-manager", "name": "Command palette", "goal": "Add a command palette opened with ⌘K",
           "criteria": "", "agents": [], "mode": "ask"}


def pm_agent(world, supervisor=None):
    chat = world.chat(rules="Commit in one sentence.")
    agents = Agents(chat, lambda: supervisor or ScriptedSupervisor())
    r = agents.create(dict(PM_FORM, projects=[world.roots["terminall"]]))
    assert r.get("ok"), r
    return chat, agents, agents.find(r["id"])


def deliver(chat, m):
    """Approves and sends the agent's current step; returns its card."""
    card = chat.find(m.card)
    ok, why, c = chat.approve(card.id)
    assert ok, why
    assert chat.send(c) == DELIVERED, c.note
    return card


def test_a_product_manager_plans_with_codex_revises_then_has_claude_build_and_test(pm):
    chat, agents, m = pm_agent(pm)
    assert m.kind == "product-manager" and m.agents == ["claude", "codex"] and m.limit == 12
    assert m.branch == "feature/command-palette" and len(m.criteria) == 4 and m.instructions.startswith("You are a product manager")
    run(agents)
    plan1 = chat.find(m.card)
    assert (plan1.slot, plan1.target.agent, plan1.target.tty) == ("planner", "codex", "ttys002")
    assert plan1.constraints[-1].startswith("Don't change any files")
    deliver(chat, m)
    pm.answer("ttys002", "PLAN v1: 1. add palette.js 2. bind ⌘K" + report("done", "Plan written"))
    run(agents)
    assert m.slots["planner"]["sid"] == plan1.target.sid and "PLAN v1" in m.plan
    revision = chat.find(m.card)
    assert revision.slot == "planner" and revision.only == [plan1.target.sid]       # the same Codex session
    assert revision.input.startswith("PLAN v1") and "(your plan from round 1)" in revision.prompt()  # its own plan
    assert [t.sid for t in revision.choices] == [plan1.target.sid]
    deliver(chat, m)
    pm.answer("ttys002", "PLAN v2: 1. add palette.js 2. bind ⌘K 3. test palette.\n" + report("done", "Plan revised"))
    run(agents)
    build = chat.find(m.card)
    assert build.target is None and "2 Claude sessions are open" in build.note      # two free: you choose
    chat.choose_target(build.id, CLAUDE_SID)
    assert build.slot == "developer-1" and build.target.agent == "claude"
    # the developer never gets the plan: the supervisor writes its part as the step's own changes
    assert build.input == "" and "PLAN v2" not in build.prompt() and "Result of the earlier step" not in build.prompt()
    assert build.changes == ["Add palette.js", "Bind ⌘K", "Test palette"]
    assert any(c.startswith("Work on the branch feature/command-palette") for c in build.constraints)
    deliver(chat, m)
    dev1 = build.target
    pm.answer(dev1.tty, "Built it." + report("done", "palette.js added"))
    run(agents)
    test = chat.find(m.card)
    assert test.slot == "developer-1" and test.target.sid == dev1.sid
    deliver(chat, m)
    pm.answer(dev1.tty, "All green." + report("done", "42 tests pass, committed"))
    run(agents)
    assert m.state == missions.DONE and "feature/command-palette" in m.note
    assert [x["body"].get("slot") for x in m.messages if x["type"] == "report"] == [
        "planner", "planner", "developer-1", "developer-1"]
    sup_input = json.loads(protocol.supervisor_input(m.definition(), m.messages, plan=m.plan))
    assert sup_input["plan"].startswith("PLAN v2") and [s["session"] for s in sup_input["agent"]["slots"]][0] != "none yet"


def test_the_second_developer_never_gets_the_first_ones_session(pm):
    sup = Supervisor(decision("send", {"project": "terminall", "slot": "developer-1", "goal": "Part A"}),
                     decision("send", {"project": "terminall", "slot": "developer-2", "goal": "Part B"}))
    chat, agents, m = pm_agent(pm, sup)
    run(agents)
    a = chat.find(m.card)
    assert a.target is None and a.state == NEEDS_INPUT          # two Claude sessions: you choose developer-1's
    chat.choose_target(a.id, CLAUDE2_SID)
    deliver(chat, m)
    pm.answer("ttys003", "A done." + report("done", "Part A"))
    run(agents)
    b = chat.find(m.card)
    assert b.slot == "developer-2" and b.avoid == [CLAUDE2_SID] and b.target.sid == CLAUDE_SID
    assert CLAUDE2_SID not in [t.sid for t in b.choices]
    assert "error" in chat.choose_target(b.id, CLAUDE2_SID)
    chat.view()                                                 # a refresh keeps the rule
    assert CLAUDE2_SID not in [t.sid for t in b.choices]


@pytest.mark.parametrize("task, problem", [
    ({"slot": "designer"}, "isn't one of this agent's sub-agents"),
    ({"slot": "planner", "agent": "claude"}, "planner is a codex sub-agent"),
    ({"slot": "", "agent": "claude"}, "no slot"),
])
def test_a_task_for_a_wrong_slot_or_worker_is_refused(pm, task, problem):
    sup = Supervisor(decision("send", dict({"project": "terminall", "goal": "Do it"}, **task)))
    chat, agents, m = pm_agent(pm, sup)
    run(agents)
    assert m.state == missions.NEEDS_YOU and problem in m.note and not [c for c in chat.cards if c.owner]


def test_a_closed_planner_session_waits_for_you_and_a_reply_lets_another_take_over(pm):
    sup = Supervisor(decision("send", {"project": "terminall", "slot": "planner", "goal": "Plan"}),
                     decision("send", {"project": "terminall", "slot": "planner", "goal": "Revise"}),
                     decision("send", {"project": "terminall", "slot": "planner", "goal": "Revise again"}))
    chat, agents, m = pm_agent(pm, sup)
    run(agents)
    deliver(chat, m)
    pm.answer("ttys002", "PLAN" + report("done", "Plan"))
    run(agents)                                                 # the plan is read; the revision is ready
    pm.codex_open = False                                       # then the planner's Codex window closes
    pm.store.request_terminal_rescan()
    pm.store.refresh()
    chat.view()                                                 # the window's refresh sees it closed
    run(agents)
    card = chat.find(m.card)
    assert card.state == NEEDS_INPUT and "has closed" in card.note and m.state == missions.APPROVAL
    assert card.choices == []                                   # no other session may take the planner's step
    assert pm.gateway.calls.count(("type", "ttys002", "")) == 1          # nothing else typed anywhere
    agents.reply(m.id, "Use a background run")
    assert "planner" not in m.slots
    run(agents)
    again = chat.find(m.card)                                   # no longer tied to the closed session
    assert again.slot == "planner" and again.only == [] and "No Codex session is free for Planner" in again.note


def test_custom_agents_keep_working_without_slots(world):
    chat, agents, m = setup(world, Supervisor(send()))
    run(agents)
    card = chat.find(m.card)
    assert card.slot == "" and card.only == [] and m.kind == "custom" and m.branch == ""
    assert "slots" not in m.definition()


def test_a_plan_too_long_to_keep_whole_is_marked_cut_and_every_step_waits_for_you(pm):
    sup = Supervisor(decision("send", {"project": "terminall", "slot": "planner", "goal": "Plan"}),
                     decision("send", {"project": "terminall", "slot": "developer-1", "goal": "Build it",
                                       "attach_plan": True}))         # an older supervisor's key: ignored
    chat, agents, m = pm_agent(pm, sup)
    m.mode = missions.ON_ITS_OWN
    run(agents)
    chat.send(run(agents)[0])
    long_plan = "START " + "step " * 3000 + "END"
    pm.answer("ttys002", long_plan + report("done", "Plan"))
    run(agents)
    assert m.plan_cut > 0 and "START" not in m.plan and m.plan.rstrip().endswith("</terminall-report>")
    assert "plan_cut" in m.definition()
    build = chat.find(m.card)
    chat.choose_target(build.id, CLAUDE_SID)
    assert build.input == "" and "step step" not in build.prompt()   # nothing of the plan goes to a developer
    assert run(agents) == [] and m.state == missions.APPROVAL         # on its own, yet a step from a cut plan waits


def test_each_agent_has_its_own_instructions_and_its_kind_keeps_its_rules(pm):
    from terminall.agent.types import PM_INSTRUCTIONS, builtin
    from terminall.agent.supervisor import system_for
    chat, agents, m = pm_agent(pm)
    assert m.instructions == PM_INSTRUCTIONS and PM_INSTRUCTIONS.startswith("You are a product manager. ")
    own = agents.create(dict(PM_FORM, projects=[pm.roots["terminall"]], name="Strict",
                             instructions="You are a strict product manager. Never accept a plan without tests."))
    strict = agents.find(own["id"])
    text = system_for(ScriptedSupervisor(), strict.type(), strict.instructions)
    assert "You are a strict product manager." in text and PM_INSTRUCTIONS not in text
    assert builtin("product-manager").mechanics() in text           # how its sub-agents work stays, whatever you wrote
    assert "You are a careful engineering lead." in system_for(ScriptedSupervisor(), None, "")


def test_the_phase_follows_the_slots_the_steps_went_to(pm):
    chat, agents, m = pm_agent(pm)
    assert agents.phase(m) == 0
    run(agents); deliver(chat, m)
    pm.answer("ttys002", "PLAN" + report("done", "Plan"))
    run(agents)
    assert agents.phase(m) == 1 and agents.view()[0]["phases"][1] == "Review"
    assert agents.plan_text(m.id)["text"].startswith("PLAN") and "error" in agents.plan_text("nope")
    deliver(chat, m)
    pm.answer("ttys002", "PLAN v2" + report("done", "Revised"))
    run(agents)
    assert agents.phase(m) == 2                                   # a developer has its step
    keys = [x["key"] for x in agents.view()[0]["messages"]]
    assert len(keys) == len(set(keys))



# ---------------------------------------------------------------- agent types: defined once, used by any agent
from terminall.agent import types as agent_types                               # noqa: E402

REVIEWER = {"name": "Reviewer and fixer", "description": "Codex reviews, Claude fixes",
            "instructions": "You are a code-quality lead. You have the code reviewed, then fixed.",
            "sub_agents": [{"label": "Reviewer", "worker": "codex", "instructions": "Reviews the code and lists problems",
                            "read_only": True, "keeps_plan": True},
                           {"label": "Fixer", "worker": "claude", "instructions": "Fixes the problems the review lists"}],
            "checks": ["Every problem in the review is fixed", "Tests pass"], "max_steps": 8, "one_project": True,
            "one_branch": True}


def test_an_agent_type_is_checked_before_it_is_kept(tmp_path):
    types = agent_types.AgentTypes(str(tmp_path / "agent-types.json"))
    for change, problem in [({"name": ""}, "name"), ({"instructions": " "}, "instructions"),
                            ({"sub_agents": [{"label": "A", "worker": "gpt"}]}, "Claude Code or Codex"),
                            ({"sub_agents": [{"label": "A", "worker": "codex"}, {"label": "a", "worker": "claude"}]}, "own name"),
                            ({"sub_agents": [{"label": f"S{i}", "worker": "codex"} for i in range(5)]}, "at most 4"),
                            ({"sub_agents": [{"label": "A", "worker": "codex", "keeps_plan": True},
                                             {"label": "B", "worker": "codex", "keeps_plan": True}]}, "Only one")]:
        assert problem in types.put(dict(REVIEWER, **change))[1]
    t, why = types.put(REVIEWER)
    assert why == "" and t.id.startswith("type-") and [s.id for s in t.sub_agents] == ["reviewer", "fixer"]
    assert t.sessions() == {"codex": 1, "claude": 1} and "reviewer (Codex)" in t.mechanics()
    assert "can't be changed" in types.put(dict(REVIEWER, id="product-manager"))[1]
    assert "can't be deleted" in types.delete("custom")
    again = agent_types.AgentTypes(str(tmp_path / "agent-types.json"))         # kept on disk
    assert [x.name for x in again.all()] == ["Product manager", "Custom agent", "Reviewer and fixer"]


def test_an_agent_of_your_own_type_runs_through_its_own_sub_agents(pm):
    types = agent_types.AgentTypes(None)
    t, _ = types.put(REVIEWER)
    chat = pm.chat()
    agents = Agents(chat, ScriptedSupervisor, types=types)
    r = agents.create({"kind": t.id, "name": "Tidy", "goal": "Tidy the parser", "criteria": [], "projects": [pm.roots["terminall"]],
                       "agents": [], "mode": "ask"})
    m = agents.find(r["id"])
    assert m.criteria == REVIEWER["checks"] and m.instructions.startswith("You are a code-quality lead") and m.branch == "feature/tidy"
    run(agents)
    review = chat.find(m.card)
    assert review.slot == "reviewer" and review.target.agent == "codex"
    assert "Your part, as Reviewer: Reviews the code and lists problems" in review.prompt()
    deliver(chat, m)
    pm.answer("ttys002", "PROBLEMS: 1. x" + report("done", "Reviewed"))
    run(agents); deliver(chat, m)
    pm.answer("ttys002", "PROBLEMS v2" + report("done", "Revised"))
    run(agents)
    fix = chat.find(m.card)
    chat.choose_target(fix.id, CLAUDE_SID)
    assert fix.slot == "fixer" and fix.input == "" and "PROBLEMS" not in fix.prompt()
    deliver(chat, m)
    pm.answer("ttys001", "Fixed" + report("done", "Fixed"))
    run(agents); deliver(chat, m)
    pm.answer("ttys001", "Tested" + report("done", "Tests pass"))
    run(agents)
    assert m.state == missions.DONE and agents.view()[0]["kindLabel"] == "Reviewer and fixer"


def test_changing_or_deleting_a_type_never_changes_an_agent_already_working(pm, tmp_path):
    inbox = Inbox(str(tmp_path / "agent-inbox.json"))
    types = agent_types.AgentTypes(None)
    t, _ = types.put(REVIEWER)
    chat = pm.chat(inbox=inbox)
    agents = Agents(chat, ScriptedSupervisor, types=types)
    m = agents.find(agents.create({"kind": t.id, "name": "Tidy", "goal": "Tidy", "criteria": [], "agents": [],
                                   "projects": [pm.roots["terminall"]]})["id"])
    types.put(dict(REVIEWER, id=t.id, name="Renamed", sub_agents=[{"label": "Solo", "worker": "claude"}]))
    assert m.type().name == "Reviewer and fixer" and [s.id for s in m.type().sub_agents] == ["reviewer", "fixer"]
    types.delete(t.id)
    run(agents)
    assert chat.find(m.card).slot == "reviewer"                     # it goes on with the type it started with
    restarted = pm.chat(inbox=Inbox(str(tmp_path / "agent-inbox.json")))
    back = restarted.missions[0]
    assert back.type().name == "Reviewer and fixer" and back.paused       # its type is in its own copy
    assert "error" in agents.create({"kind": t.id, "name": "New", "goal": "g", "criteria": ["c"],
                                     "projects": [pm.roots["terminall"]]})    # but no new agent of a deleted type



def test_claude_code_runs_with_the_chosen_model_whatever_its_own_settings_say(monkeypatch):
    from terminall.agent import providers
    monkeypatch.setattr(providers, "find_cli", lambda name: "/bin/claude")
    a = ClaudeCodeProvider(model="claude-opus-5-5").ask_args("/bin/claude", "S", "I", protocol.DECISION_SCHEMA)
    assert a[a.index("--model") + 1] == "claude-opus-5-5" and a[a.index("--setting-sources") + 1] == ""
    d = ClaudeCodeProvider(model="claude-opus-5-5").args("/bin/claude", "request", ["p"])
    assert d[d.index("--model") + 1] == "claude-opus-5-5"


def test_the_window_pins_claude_codes_model_to_the_setting(tmp_path):
    from terminall.desktop.bridge import Bridge
    from conftest import FakeGateway
    gw = FakeGateway()
    store = Store(gw, claude_dir=str(tmp_path), own_tty="ttys009")
    bridge = Bridge(store, gw)
    bridge._settings["agent"] = dict(bridge._settings.get("agent") or {}, enabled=True, provider="claude-code")
    assert bridge._agent_provider().model == "claude-opus-5-5"              # Opus 5.5 unless you choose another
    assert bridge.agent_view()["model"] == "claude-opus-5-5"
    bridge._settings["agent"]["model"] = "claude-sonnet-5-5"
    assert bridge._agent_supervisor().model == "claude-sonnet-5-5"


def test_the_supervisor_writes_each_step_itself_within_one_prompt(pm):
    from terminall.agent import drafts, protocol
    from terminall.agent.types import builtin
    assert "attach_plan" not in protocol.DECISION_SCHEMA["properties"]["task"]["properties"]
    assert "attach_plan" not in protocol.SUPERVISOR_SYSTEM
    mechanics = builtin("product-manager").mechanics()
    assert "no other sub-agent ever does" in mechanics and "in your own words" in mechanics
    # a step longer than one prompt can hold is refused, never cut (a cut step would lose its tests last)
    big = decision("send", {"project": "terminall", "agent": "claude", "goal": "Build it",
                            "changes": ["x" * 600] * 8})
    d, why = protocol.validate_decision(big, ["terminall"], ["claude"])
    assert d is None and "more than the 4500 a step can hold" in why
    # the largest step that is let through, with the lines terminALL adds, still fits the prompt whole
    full = {"project": "terminall", "slot": "developer-1", "goal": "g" * 300,
            "changes": ["c" * 345] * 12, "constraints": [], "acceptance": []}
    sup = Supervisor(decision("send", full))
    chat, agents, m = pm_agent(pm, sup)
    d, why = protocol.validate_decision(sup.decisions[0], ["terminall"], ["claude", "codex"],
                                        slots={"planner": "codex", "developer-1": "claude", "developer-2": "claude"})
    assert why == "" and protocol.task_size(d["task"]) <= protocol.MAX_TASK
    run(agents)
    card = chat.find(m.card)
    assert card.goal == "g" * 300 and card.changes[-1] == "c" * 345 and card.constraints[-1].startswith("Work on the branch")
    core = drafts.render(card).split(" " + protocol.REPORT_INSTRUCTION)[0]
    assert len(core) <= drafts.MAX_PROMPT and core.endswith(card.constraints[-1])


def test_the_supervisors_first_constraints_stay_when_terminall_adds_its_own(pm):
    own = [f"Keep rule {n}" for n in range(1, 13)]
    sup = Supervisor(decision("send", {"project": "terminall", "slot": "developer-1", "goal": "Build it",
                                       "constraints": own}))
    chat, agents, m = pm_agent(pm, sup)
    run(agents)
    card = chat.find(m.card)
    assert card.constraints[0] == "Keep rule 1" and len(card.constraints) == 12
    assert card.constraints[-2].startswith("Your part, as Developer 1") and card.constraints[-1].startswith("Work on the branch")
