"""General Agent Chat: drafting, routing, approval and dispatch, with a simulated Claude Code session
in "terminall" and a simulated Codex session in "paperbell". Every keystroke is recorded; nothing
reaches a real terminal."""
import json
import subprocess
import time

import pytest

from terminall.desktop import settings as desktop_settings

from terminall import store as store_module
from terminall.agent import drafts
from terminall.agent.runs import Runner
from terminall.agent.chat import AgentChat
from terminall.agent.drafts import AWAITING, BLOCKED, DELIVERED, FAILED, NEEDS_INPUT, UNCERTAIN
from terminall.agent.keychain import Keychain, MemoryKeychain
from terminall.agent.providers import AnthropicProvider, FakeProvider, Plan, ProviderError, validate
from terminall.messaging import ClaudeMessenger
from terminall.store import Store

from conftest import FakeGateway, user
from test_codex_rollout import line as rollout_line
from test_questions import CODEX_APPROVAL

REQUEST = "Add a command palette to Terminall and improve draft search in Paperbell."
CLAUDE_SID = "11111111-1111-4111-8111-111111111111"
CODEX_THREAD = "00000000-0000-7000-8000-0000000000c1"


class Sessions(FakeGateway):
    """Two simulated sessions: what is on their input line, and their record of submitted prompts."""

    def __init__(self, world):
        super().__init__()
        self.world = world
        self.input = {"ttys001": "", "ttys002": ""}
        self.menu = {"ttys001": False, "ttys002": False}
        self.front = {"ttys001": True, "ttys002": True}
        self.on_type = None                          # a test hook, called before each keystroke lands

    def type_text(self, tty, text):
        if self.on_type:
            self.on_type(tty, text)
        self.calls.append(("type", tty, text))
        if text:
            self.input[tty] += text
        else:                                        # Enter: the session records what was on its input line
            self.world.record(tty, self.input[tty])
            self.input[tty] = ""
        return True, "ok"

    def clear_input(self, tty):
        self.calls.append(("clear", tty))
        self.input[tty] = ""
        return True, "ok"

    def read_screen(self, tty):
        if self.menu[tty]:
            return CODEX_APPROVAL
        if tty == "ttys001":
            return f"⏺ Done.\n\n─────\n❯ {self.input[tty]}\n─────\n  ⏵⏵ auto mode on"
        return f"• Done.\n\n› {self.input[tty] or 'Ask Codex to do anything'}\n\n  GPT high · /x · t\n"

    def read_tabs(self, ttys):
        return {t: ("", "", self.read_screen(t)) for t in ttys}

    def agent_in_foreground(self, tty, agent):
        return self.front[tty]

    def claude_in_foreground(self, tty):
        return self.front[tty]


class World:
    def __init__(self, tmp_path, monkeypatch):
        self.tmp = tmp_path
        self.roots = {}
        for name in ("terminall", "paperbell"):
            root = tmp_path / "code" / name
            root.mkdir(parents=True)
            subprocess.run(["git", "init", "-q", str(root)], check=True)
            self.roots[name] = str(root)
        claude = tmp_path / "claude"
        (claude / "sessions").mkdir(parents=True)
        proj = claude / "projects" / "-terminall"
        proj.mkdir(parents=True)
        self.claude_transcript = proj / f"{CLAUDE_SID}.jsonl"
        self.claude_transcript.write_text(user(time.time() - 600, "Earlier work") + "\n")
        self.session_file = claude / "sessions" / "4242.json"
        self.set_claude_status("idle")
        home = tmp_path / "codex"
        folder = home / "sessions" / "2026" / "12" / "02"
        folder.mkdir(parents=True)
        self.rollout = folder / f"rollout-2026-12-02T10-00-00-{CODEX_THREAD}.jsonl"
        self.rollout.write_text("\n".join([
            rollout_line(0, "session_meta", {"id": CODEX_THREAD, "cwd": self.roots["paperbell"], "history_mode": "paginated"}),
            rollout_line(1, "token_usage_record", {"response_id": "r0", "usage": {"output_tokens": 5, "total_tokens": 50}}),
        ]) + "\n")
        (home / "tui-thread-reference-capabilities").mkdir()
        (home / "tui-thread-reference-capabilities" / CODEX_THREAD).touch()
        self.codex_open = True
        table = lambda: ({"ttys002": [dict(pid=5100, pgid=5100, tpgid=5100, sec=60, args="codex", name="codex")]}
                         if self.codex_open else {})
        monkeypatch.setattr(store_module, "tty_process_table", table)
        monkeypatch.setattr(store_module, "working_dirs", lambda pids: {5100: self.roots["paperbell"]})
        monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("ttys001", "claude")})
        monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [])
        self.recorded: dict[str, list[str]] = {}
        self.gateway = Sessions(self)
        self.store = Store(self.gateway, claude_dir=str(claude), own_tty="ttys009", codex_home=str(home))
        self.store.refresh()

    def set_claude_status(self, status):
        self.session_file.write_text(json.dumps(dict(
            pid=4242, sessionId=CLAUDE_SID, cwd=self.roots["terminall"], name="terminall-7", status=status,
            startedAt=int((time.time() - 900) * 1000), statusUpdatedAt=int(time.time() * 1000))))

    def record(self, tty, text):
        self.recorded.setdefault(tty, []).append(text)          # every prompt a session took, in order
        if tty == "ttys001":
            with open(self.claude_transcript, "a") as fh:
                fh.write(user(time.time(), text) + "\n")
        else:
            item = {"type": "item_completed", "item": {"type": "UserMessage", "content": [{"type": "text", "text": text}]}}
            with open(self.rollout, "a") as fh:
                fh.write(json.dumps({"timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
                                     "type": "event_msg", "payload": item}) + "\n")

    def chat(self, provider=None, rules="", inbox=None, runner=None):
        # no background runs unless a test asks for them: never the agents installed on this machine
        return AgentChat(self.store, self.gateway, ClaudeMessenger(self.store, self.gateway, sleep=lambda s: None),
                         lambda: provider or FakeProvider(), sleep=lambda s: None, confirm_wait=2,
                         rules=lambda: rules, inbox=inbox, runner=runner or Runner({}))


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def cards_by_project(chat):
    return {c.project: c for c in chat.cards}


# ---------------------------------------------------------------- the acceptance scenario
def test_two_projects_two_cards_sent_one_at_a_time(world):
    chat = world.chat()
    assert chat.draft(REQUEST) == {"cards": 2, "questions": []}
    cards = cards_by_project(chat)
    t, p = cards["terminall"], cards["paperbell"]
    assert (t.target.agent, t.target.sid, p.target.agent, p.target.sid) == ("claude", CLAUDE_SID, "codex", "codex:5100")
    assert "command palette" in t.prompt() and "draft search" not in t.prompt()
    assert "draft search" in p.prompt() and "command palette" not in p.prompt()
    assert t.state == p.state == AWAITING and world.gateway.calls == []        # nothing typed before approval

    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED
    assert [c for c in world.gateway.calls if c[1] == "ttys001"] == [("type", "ttys001", t.prompt()), ("type", "ttys001", "")]
    assert not [c for c in world.gateway.calls if c[1] == "ttys002"] and p.state == AWAITING

    ok, _, card = chat.approve(p.id)
    assert ok and chat.send(card) == DELIVERED
    assert [c for c in world.gateway.calls if c[1] == "ttys002"] == [("type", "ttys002", p.prompt()), ("type", "ttys002", "")]
    view = {c["project"]: c for c in chat.view()["cards"]}
    assert view["terminall"]["state"] == view["paperbell"]["state"] == DELIVERED
    assert view["paperbell"]["target"]["sid"] == "codex:5100"                   # links to that session's timeline


def test_a_codex_session_that_closed_or_shows_a_menu_blocks_its_card_only(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t, p = cards_by_project(chat)["terminall"], cards_by_project(chat)["paperbell"]
    world.gateway.menu["ttys002"] = True                                       # Codex asks for approval
    ok, _, card = chat.approve(p.id)
    assert ok and chat.send(card) == BLOCKED and "menu" in p.note
    world.gateway.menu["ttys002"] = False
    world.codex_open = False                                                   # then its window closes
    world.store.request_terminal_rescan()
    world.store.refresh()
    ok, _, card = chat.approve(p.id)
    assert ok and chat.send(card) == BLOCKED and "closed" in p.note
    assert not [c for c in world.gateway.calls if c[1] == "ttys002"]           # nothing typed into it
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED and p.state == BLOCKED          # the other card is unaffected


def test_a_failure_leaves_the_other_card_alone(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t, p = cards_by_project(chat)["terminall"], cards_by_project(chat)["paperbell"]
    world.gateway.type_text = lambda tty, text: (False, "osascript: Terminal got an error")
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == FAILED and "Terminal got an error" in t.note
    assert p.state == AWAITING


# ---------------------------------------------------------------- approval binding
def test_editing_takes_the_approval_back_and_repeated_clicks_send_once(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    ok, _, card = chat.approve(t.id)
    assert ok and not chat.approve(t.id)[0]                                    # a second click does nothing
    assert chat.edit(t.id, {"goal": "x"})["error"]                             # on its way: can't edit
    t.state = AWAITING                                                         # (as if never sent)
    t.approved = t.binding()
    chat.edit(t.id, {"goal": "Add a command palette (⌘K)"})
    assert t.approved == "" and t.state == AWAITING
    t.approved = "stale"
    t.state = drafts.SENDING
    assert chat.send(t) == BLOCKED and "changed after approval" in t.note and world.gateway.calls == []


def test_the_exact_prompt_is_shown_and_typed(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    chat.edit(t.id, {"changes": ["Open it with ⌘K\nand Esc closes it", "  "], "constraints": ["Keep / working"]})
    view = next(c for c in chat.view()["cards"] if c["id"] == t.id)
    assert "\n" not in view["prompt"] and "(1) Open it with ⌘K and Esc closes it" in view["prompt"]
    assert "Constraints: (1) Keep / working" in view["prompt"]
    ok, _, card = chat.approve(t.id)
    chat.send(card)
    assert world.gateway.calls[0] == ("type", "ttys001", view["prompt"])


def test_the_rules_line_is_part_of_what_is_approved_and_typed(world):
    chat = world.chat(rules=desktop_settings.DEFAULT_RULES)
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    view = next(c for c in chat.view()["cards"] if c["id"] == t.id)
    assert view["prompt"].endswith(" Rules: " + desktop_settings.DEFAULT_RULES)
    ok, _, card = chat.approve(t.id)
    chat.send(card)
    assert world.gateway.calls[0] == ("type", "ttys001", view["prompt"])


# ---------------------------------------------------------------- safeguards before typing
def test_a_busy_or_asking_claude_session_blocks(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    for status, words in (("busy", "is working"), ("waiting", "is asking")):
        world.set_claude_status(status)
        world.store.refresh()
        t.state = AWAITING
        ok, _, card = chat.approve(t.id)
        assert ok and chat.send(card) == BLOCKED and words in t.note
    assert world.gateway.calls == []


def test_a_draft_in_the_box_is_cleared_and_the_card_is_sent_alone(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.gateway.input["ttys001"] = "half-written draft"
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED
    assert world.gateway.calls[:3] == [("clear", "ttys001"), ("type", "ttys001", t.prompt()), ("type", "ttys001", "")]
    assert world.recorded["ttys001"] == [t.prompt()]                         # the draft never went out
    assert any("in place of the text that was there" in note for _, _, note in t.log)


def test_a_hand_typed_message_waiting_in_the_box_is_replaced_by_the_card(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    messenger = chat.dispatcher.messenger
    messenger.submit(world.store.find_session(CLAUDE_SID), "my own message").work()
    assert messenger.is_pending_for(CLAUDE_SID) and world.gateway.input["ttys001"] == "my own message"
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED
    assert not messenger.is_pending_for(CLAUDE_SID)                            # its text was cleared with the rest
    assert world.recorded["ttys001"] == [t.prompt()]


class StuckDraft(Sessions):
    """An input box whose text the clear only shortens."""

    def clear_input(self, tty):
        self.calls.append(("clear", tty))
        self.input[tty] = self.input[tty][:5]
        return True, "ok"


def test_a_draft_that_cant_be_cleared_blocks_and_nothing_is_typed(world):
    world.gateway.__class__ = StuckDraft
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.gateway.input["ttys001"] = "half-written draft"
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == BLOCKED and "couldn't be cleared" in t.note and "Nothing was sent" in t.note
    assert world.gateway.calls == [("clear", "ttys001")] * 2      # again while it got shorter, then it stopped


class LongLeftover(Sessions):
    """A long text left in the box (a step that wasn't submitted): each clear erases only part of it."""

    def clear_input(self, tty):
        self.calls.append(("clear", tty))
        self.input[tty] = self.input[tty][:-250]
        return True, "ok"


def test_a_long_text_left_in_the_box_takes_several_clears_then_the_card_goes_alone(world):
    world.gateway.__class__ = LongLeftover
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.gateway.input["ttys001"] = "an earlier step that was typed but never submitted " * 12
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED
    assert world.gateway.calls[:4] == [("clear", "ttys001")] * 3 + [("type", "ttys001", t.prompt())]
    assert world.recorded["ttys001"] == [t.prompt()]                         # the leftover never went out
    assert any("in place of the text that was there" in note for _, _, note in t.log)


def test_a_session_that_changes_while_its_box_is_cleared_gets_nothing(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.gateway.input["ttys001"] = "half-written draft"
    real_clear = world.gateway.clear_input

    def clear_then_leave(tty):
        world.gateway.front[tty] = False                    # the agent left the foreground meanwhile
        return real_clear(tty)
    world.gateway.clear_input = clear_then_leave
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == BLOCKED and "left the foreground" in t.note and "was cleared" in t.note
    assert world.gateway.calls == [("clear", "ttys001")]


def test_a_suggestion_the_clear_cant_remove_is_replaced_by_typing(world):
    class Suggesting(Sessions):
        """Shows a suggestion while its box is empty; typing replaces it, deleting keys don't touch it."""

        def read_screen(self, tty):
            if tty == "ttys001" and not self.input[tty]:
                return "⏺ Done.\n\n─────\n❯ run the tests next\n─────\n  ⏵⏵ auto mode on"
            return super().read_screen(tty)

        def clear_input(self, tty):
            self.calls.append(("clear", tty))
            return True, "ok"
    world.gateway.__class__ = Suggesting
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == DELIVERED and world.recorded["ttys001"] == [t.prompt()]


def test_a_menu_that_opens_after_typing_stops_the_enter(world):
    chat = world.chat()
    chat.draft(REQUEST)
    p = cards_by_project(chat)["paperbell"]
    world.gateway.on_type = lambda tty, text: world.gateway.menu.__setitem__(tty, bool(text))
    ok, _, card = chat.approve(p.id)
    assert ok and chat.send(card) == BLOCKED and "nothing was submitted" in p.note
    assert world.gateway.calls == [("type", "ttys002", p.prompt())]           # no Enter


def test_unconfirmed_delivery_is_uncertain_and_needs_an_explicit_retry(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.record = lambda tty, text: None                                    # the session never records it
    ok, _, card = chat.approve(t.id)
    assert ok and chat.send(card) == UNCERTAIN
    assert not chat.approve(t.id)[0]
    assert chat.approve(t.id, retry=True)[0]


def test_without_a_session_the_card_waits_and_says_what_is_needed(world):
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    chat = world.chat()
    chat.draft(REQUEST)
    p = cards_by_project(chat)["paperbell"]
    assert p.state == NEEDS_INPUT and "No Claude Code or Codex session is open in paperbell" in p.note
    assert not chat.approve(p.id)[0]


def test_an_unknown_project_asks(world):
    chat = world.chat()
    chat.draft("Fix the login bug in Nowhere")
    card = chat.cards[0] if chat.cards else None
    assert card is None or card.state == NEEDS_INPUT
    q = chat.view()["requests"][-1]
    assert card is not None or q["questions"]


# ---------------------------------------------------------------- providers
def test_the_anthropic_provider_sends_only_the_request_and_project_names(world):
    sent = {}

    class FakeClient:
        class messages:
            @staticmethod
            def create(**kw):
                sent.update(kw)

                class Block:
                    type, text = "text", json.dumps({"tasks": [{
                        "project": "terminall", "goal": "Add a palette", "changes": ["Palette"], "constraints": [],
                        "acceptance": [], "assumptions": [], "source": "palette"}], "questions": []})

                class Response:
                    stop_reason, content = "end_turn", [Block()]
                return Response()

    chat = world.chat(AnthropicProvider("sk-ant-test", client=FakeClient()))
    assert chat.draft(REQUEST) == {"cards": 1, "questions": []}
    body = json.dumps(sent)
    assert REQUEST in body and "terminall" in body and "paperbell" in body
    assert str(world.tmp) not in body and "Earlier work" not in body          # no paths, no transcript text
    assert sent["model"] == "claude-opus-5-5"


def test_the_anthropic_provider_needs_a_saved_key():
    with pytest.raises(ProviderError, match="No API key"):
        AnthropicProvider(None).plan("x", [])


def test_provider_output_is_untrusted():
    plan = validate(Plan([{"project": "TERMINALL", "goal": "ok", "changes": ["a", 3], "constraints": "no"},
                          {"project": "x", "goal": ""}, "junk"], ["q", 5]), ["terminall"])
    assert plan.tasks == [{"agent": "any", "after": -1, "project": "terminall", "goal": "ok", "changes": ["a"],
                           "constraints": [], "acceptance": [],
                           "assumptions": [], "source": ""}] and plan.questions == ["q"]
    card = drafts.new_card("terminall", "Goal\x1b[201~ with keys", ["\x03stop"])
    assert "\x1b" not in card.prompt() and "\x03" not in card.prompt()


def test_fake_provider_splits_by_project():
    plan = FakeProvider().plan(REQUEST + " Also add tests to Terminall; and fix typos.", ["terminall", "paperbell"])
    by = {t["project"]: t for t in plan.tasks}
    assert by["terminall"]["changes"] == ["Add a command palette to Terminall", "Add tests to Terminall", "Fix typos"]
    assert by["paperbell"]["changes"] == ["Improve draft search in Paperbell"]


# ---------------------------------------------------------------- keychain
def test_keychain_uses_stdin_for_the_key():
    calls = []
    kc = Keychain(service="svc", account="acct", run=lambda args, stdin: (calls.append((args, stdin)) or (0, "")))
    assert kc.save("sk-ant-api03-abcdefghijklmnop")[0]
    args, stdin = calls[0]
    assert args == ["-i"] and "sk-ant-api03-abcdefghijklmnop" in stdin
    assert not any("sk-ant" in a for a in args)
    assert not kc.save("not a key; rm -rf ~")[0] and len(calls) == 1


def test_memory_keychain():
    kc = MemoryKeychain()
    assert kc.load() is None and kc.save("sk-ant-api03-abcdefghijklmnop")[0] and kc.has_key()
    assert kc.delete() and not kc.has_key()


# ---------------------------------------------------------------- the window's calls
def test_a_default_bridge_has_the_chat_off_and_never_reads_a_key(world):
    from terminall.desktop.bridge import Bridge
    bridge = Bridge(world.store, world.gateway, runner=Runner({}))
    assert bridge.agent_view() == {"enabled": False, "provider": "fake", "providerLabel": FakeProvider.label,
                                   "model": "", "demo": False}
    assert bridge.agent_key_status() == {"saved": False, "available": False}
    assert "off" in bridge.agent_draft(REQUEST)["error"] and world.gateway.calls == []


def test_the_key_goes_to_the_keychain_and_never_back_to_the_page(world, tmp_path):
    from terminall.desktop.bridge import Bridge
    kc = MemoryKeychain()
    bridge = Bridge(world.store, world.gateway, runner=Runner({}), settings_path=str(tmp_path / "desktop.json"), keychain=kc)
    saved = bridge.save_settings({"agent": {"enabled": True, "provider": "anthropic", "model": "claude-sonnet-5-5"}})
    assert saved["settings"]["agent"] == {"enabled": True, "provider": "anthropic", "model": "claude-sonnet-5-5",
                                       "instructions": "", "rules": desktop_settings.DEFAULT_RULES,
                                       "language": "English"}
    assert bridge.agent_save_key("sk-ant-api03-secretsecretsecret") == {"saved": True}
    assert bridge.agent_key_status() == {"saved": True, "available": True}
    for out in (bridge.agent_view(), bridge.settings(), bridge.state({})):
        assert "secretsecret" not in json.dumps(out)
    assert "secretsecret" not in (tmp_path / "desktop.json").read_text()
    assert bridge._agent_provider().api_key == "sk-ant-api03-secretsecretsecret"
    assert bridge.agent_delete_key() == {"saved": False}


def test_the_demo_drafts_with_the_built_in_splitter(world):
    from terminall.desktop.bridge import Bridge
    from test_bridge import wait_until
    bridge = Bridge(world.store, world.gateway, agent_demo=True)
    bridge.save_settings({"agent": {"enabled": False, "provider": "anthropic"}})      # the demo ignores this
    assert bridge.agent_view()["enabled"] and bridge.agent_view()["provider"] == "fake"
    r = bridge.agent_draft(REQUEST)
    assert r["started"] and r["id"]
    wait_until(lambda: len(bridge.agent_view()["cards"]) == 2)


def test_sending_through_the_window(world, tmp_path):
    from terminall.desktop.bridge import Bridge
    from test_bridge import wait_until
    bridge = Bridge(world.store, world.gateway, runner=Runner({}), settings_path=str(tmp_path / "d.json"), keychain=MemoryKeychain())
    bridge.save_settings({"agent": {"enabled": True}})
    bridge._agent.dispatcher.sleep = lambda s: None
    bridge._agent.dispatcher.confirm_wait = 2
    bridge.agent_draft(REQUEST)
    wait_until(lambda: len(bridge.agent_view()["cards"]) == 2)
    cards = {c["project"]: c for c in bridge.agent_view()["cards"]}
    tcard = cards["terminall"]
    assert "changed" in bridge.agent_approve(tcard["id"], tcard["prompt"] + " extra", tcard["target"]["sid"])["error"]
    assert "changed" in bridge.agent_approve(tcard["id"], tcard["prompt"], "codex:5100")["error"]
    assert bridge.agent_approve(tcard["id"], tcard["prompt"], tcard["target"]["sid"]) == {"ok": True}
    wait_until(lambda: {c["project"]: c for c in bridge.agent_view()["cards"]}["terminall"]["state"] == DELIVERED)
    assert {c["project"]: c for c in bridge.agent_view()["cards"]}["paperbell"]["state"] == AWAITING
    sent = [c for c in world.gateway.calls if c[1] == "ttys001"]
    assert sent == [("type", "ttys001", cards["terminall"]["prompt"]), ("type", "ttys001", "")]


def test_a_hand_typed_send_waits_while_a_card_goes_out(world):
    from terminall.desktop.bridge import Bridge
    bridge = Bridge(world.store, world.gateway, agent_demo=True)
    bridge._agent.dispatcher.active = CLAUDE_SID
    assert bridge.send(CLAUDE_SID, "hello") == {"clear": False} and world.gateway.calls == []
    assert "being sent to this session" in bridge.state({})["notices"][0]["message"]


def test_a_typed_card_needs_an_explicit_retry_even_after_an_edit(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.record = lambda tty, text: None
    ok, _, card = chat.approve(t.id)
    assert chat.send(card) == UNCERTAIN and t.sent_text
    chat.edit(t.id, {"goal": "Add a palette"})                                 # an edit…
    assert t.state == AWAITING and "Retry" in t.note
    assert not chat.approve(t.id)[0] and t not in chat.approve_ready()         # …doesn't skip the retry
    view = next(c for c in chat.view()["cards"] if c["id"] == t.id)
    assert view["retry"] and not view["approvable"] and view["prompt"] != view["sent"]
    assert chat.approve(t.id, retry=True, shown=(t.prompt(), t.target.sid))[0]


def test_approve_all_sends_only_the_unchanged_cards_the_page_showed(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t, p = cards_by_project(chat)["terminall"], cards_by_project(chat)["paperbell"]
    shown = {t.id: (t.prompt(), t.target.sid), p.id: (p.prompt(), p.target.sid)}
    chat.edit(p.id, {"goal": "Changed after the page drew it"})
    approved = chat.approve_ready(shown)
    assert approved == [t] and p.state == AWAITING


def test_two_repositories_with_one_name_are_chosen_by_folder(world, tmp_path):
    other = tmp_path / "elsewhere" / "terminall"
    other.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(other)], check=True)
    known = drafts.projects(world.store) + [drafts.Project("terminall", str(other))]
    card = drafts.new_card("terminall", "Add a palette")
    drafts.route(card, known)
    assert card.state == NEEDS_INPUT and "Several projects" in card.note
    assert sorted(p.root for p in card.projects) == sorted([world.roots["terminall"], str(other)])
    chat = world.chat()
    chat.cards.append(card)
    assert chat.choose_project(card.id, world.roots["terminall"]) == {"ok": True}
    assert card.root == world.roots["terminall"] and card.target.sid == CLAUDE_SID and card.state == AWAITING


def test_a_folder_that_no_longer_exists_is_not_a_project(world):
    import shutil
    shutil.rmtree(world.roots["paperbell"])
    assert "paperbell" not in [p.name for p in drafts.projects(world.store)]


# ---------------------------------------------------------------- chains: one session's answer feeds the next
class ChainProvider:
    """Codex writes a report in paperbell; then Claude, in terminall, implements it."""
    def plan(self, request, names):
        return Plan([
            {"project": "paperbell", "agent": "codex", "after": -1, "goal": "Write a report of improvements",
             "changes": ["List improvements and new features"], "constraints": ["Don't change any files"],
             "acceptance": [], "assumptions": [], "source": "report"},
            {"project": "terminall", "agent": "claude", "after": 0, "goal": "Implement the report attached below",
             "changes": [], "constraints": [], "acceptance": [], "assumptions": [], "source": "implement"},
        ], [])


def codex_answers(world, text, aborted=False):
    """The Codex session works on the prompt, writes its answer and ends its turn."""
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    event = lambda payload: json.dumps({"timestamp": now, "type": "event_msg", "payload": payload})
    with open(world.rollout, "a") as fh:
        fh.write(event({"type": "task_started"}) + "\n")
        fh.write(event({"type": "item_completed", "item": {"type": "AgentMessage",
                                                           "content": [{"type": "text", "text": text}]}}) + "\n")
        fh.write(event({"type": "turn_aborted" if aborted else "task_complete"}) + "\n")


@pytest.fixture
def chain(world, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    c = world.chat(provider=ChainProvider(), rules="Commit in one sentence.")
    c.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    first, second = sorted(c.cards, key=lambda x: x.step)
    return c, first, second


def test_a_chain_waits_for_its_approval_then_for_the_earlier_answer(world, chain):
    chat, first, second = chain
    assert (first.step, second.step, second.after) == (1, 2, first.id) and first.chain == second.chain
    assert first.target.agent == "codex" and second.target.agent == "claude"
    assert second.state == drafts.WAITING
    assert chat.approve(first.id)[1].startswith("Approve the chain first")
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))[0]
    assert chat.approve(second.id)[1] == "This step waits for the earlier step's answer."
    ok, _, card = chat.approve(first.id)
    assert ok and chat.send(card) == DELIVERED
    world.store.refresh()
    assert chat.advance() == [] and second.state == drafts.WAITING and "finish step 1" in second.note

    report = "Improvements:\n- Faster search\n\nNew features:\n- Export to CSV"
    codex_answers(world, report)
    world.store.refresh()
    assert chat.advance() == [(second, False)] and second.state == AWAITING
    prompt = second.prompt()
    assert "Result of the earlier step (Codex · " in prompt
    assert "Improvements: - Faster search  New features: - Export to CSV" in prompt
    assert prompt.endswith(" Rules: Commit in one sentence.")
    ok, _, card = chat.approve(second.id)
    assert ok and chat.send(card) == DELIVERED
    assert world.gateway.calls[-2] == ("type", "ttys001", prompt)


def test_an_automatic_chain_sends_each_step_when_the_earlier_one_has_answered(world, chain):
    chat, first, second = chain
    ok, _, now = chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    assert ok and now == [first]
    assert chat.send(first) == DELIVERED
    codex_answers(world, "A short report.")
    world.store.refresh()
    assert chat.advance() == [(second, True)] and second.state == drafts.SENDING
    assert chat.send(second) == DELIVERED and "A short report." in world.gateway.calls[-2][2]


def test_an_interrupted_step_hands_nothing_on(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, None)
    chat.send(first)
    codex_answers(world, "Half a rep", aborted=True)
    world.store.refresh()
    assert chat.advance() == [] and not second.input and "interrupted" in second.note


def test_the_chain_approval_covers_its_steps_text_and_sessions(world, chain):
    chat, first, second = chain
    shown = chat.revision(first.chain)
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, shown)[0]
    assert chat.choose_target(second.id, second.target.sid) == {"ok": True} and second.chain_mode == "steps"  # same session
    chat.edit(second.id, {"goal": "Implement only the first item of the report"})                       # edited text
    assert first.chain_mode == "" and second.chain_mode == ""
    assert chat.approve(first.id)[1].startswith("Approve the chain first")
    assert chat.approve_chain(first.chain, drafts.CHAIN_AUTO, shown)[1].startswith("The chain changed")    # a stale review
    assert chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))[0]


def test_a_later_edit_stops_an_automatic_chain_until_it_is_approved_again(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    chat.send(first)
    chat.edit(second.id, {"constraints": ["Only touch README.md"]})
    codex_answers(world, "A short report.")
    world.store.refresh()
    assert chat.advance() == [] and second.state == drafts.WAITING and second.chain_mode == ""


def test_a_long_answer_is_cut_before_the_rules(world, chain):
    chat, first, second = chain
    drafts.attach(second, "start " + "x" * drafts.MAX_INPUT + " the report", "Codex · paperbell")
    assert second.input_cut == 17 and second.input.endswith(" the report")         # the end is kept
    assert second.prompt().endswith(" Rules: Commit in one sentence.")
    assert "(Codex · paperbell) [its first 17 characters were cut; they are in that session]: xxx" in second.prompt()


def test_removing_a_step_removes_the_steps_that_need_it(world, chain):
    chat, first, second = chain
    assert chat.remove(first.id) == {"ok": True, "removed": 2} and chat.cards == []


def test_a_whole_chain_comes_off_the_list_once_no_step_is_on_its_way(world, chain):
    chat, first, second = chain
    view = lambda: chat.view()
    listed = lambda: {c["id"]: c for c in view()["chains"]}
    assert listed()[first.chain]["removable"]
    assert all(not c["removable"] for c in view()["cards"])           # a step goes with its chain
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))[0]
    ok, _, card = chat.approve(first.id)
    assert ok and card.state == drafts.SENDING
    assert not listed()[first.chain]["removable"]
    assert "on its way" in chat.remove_chain(first.chain)["error"] and len(chat.cards) == 2
    assert chat.send(card) == DELIVERED                               # sent: it can go now
    assert chat.remove_chain(first.chain) == {"ok": True, "removed": 2} and chat.cards == []
    assert "error" in chat.remove_chain(first.chain)


def test_a_sent_card_on_its_own_can_be_removed(world):
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    ok, _, c = chat.approve(card.id)
    assert ok
    assert not next(v for v in chat.view()["cards"] if v["id"] == card.id)["removable"]   # on its way
    assert chat.send(c) == DELIVERED
    shown = next(v for v in chat.view()["cards"] if v["id"] == card.id)
    assert shown["removable"] and not shown["editable"]
    assert chat.remove(card.id) == {"ok": True, "removed": 1} and chat.cards == []


def test_steps_must_point_back_to_a_kept_earlier_task():
    tasks = [{"goal": "a", "after": 1}, {"goal": ""}, {"goal": "c", "after": 0}, {"goal": "d", "after": 1},
             {"goal": "e", "after": True}]
    assert [t["after"] for t in validate(Plan(tasks, []), []).tasks] == [-1, 0, -1, -1]


def test_an_enter_taken_as_part_of_a_long_paste_is_pressed_again(world):
    """Codex can swallow the Enter that comes while it still reads a long paste: the text stays in the box."""
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    swallowed = []
    real = world.gateway.type_text

    def type_text(tty, text):
        if text == "" and not swallowed:
            swallowed.append(tty)                     # this Enter becomes a newline in the paste
            world.gateway.calls.append(("type", tty, text))
            return True, "ok"
        return real(tty, text)
    world.gateway.type_text = type_text
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == DELIVERED
    enters = [x for x in world.gateway.calls if x == ("type", "ttys002", "")]
    assert len(enters) == 2


def test_a_paste_drawn_late_is_waited_for_not_taken_as_sent(world):
    """Codex can take seconds to draw a long paste: an empty box right after typing isn't a sent prompt."""
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    hidden = {"reads": 3}
    real = world.gateway.read_screen

    def read_screen(tty):
        if tty == "ttys002" and world.gateway.input[tty] and hidden["reads"]:
            hidden["reads"] -= 1
            return "• Done.\n\n› Ask Codex to do anything\n\n  GPT high · /x · t\n"
        return real(tty)
    world.gateway.read_screen = read_screen
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == DELIVERED
    assert [x for x in world.gateway.calls if x == ("type", "ttys002", "")] == [("type", "ttys002", "")]


class ReverseProvider:
    """Claude plans in terminall; then Codex, in paperbell, follows the plan."""
    def plan(self, request, names):
        return Plan([
            {"project": "terminall", "agent": "claude", "after": -1, "goal": "Write a plan", "changes": [],
             "constraints": ["Don't change any files"], "acceptance": [], "assumptions": [], "source": "plan"},
            {"project": "paperbell", "agent": "codex", "after": 0, "goal": "Follow the plan attached below",
             "changes": [], "constraints": [], "acceptance": [], "assumptions": [], "source": "follow"},
        ], [])


def claude_answers(world, text, interrupted=False):
    from conftest import assistant
    now = time.time()
    with open(world.claude_transcript, "a") as fh:
        fh.write(assistant(now, "msg-a", [{"type": "text", "text": text}], stop="tool_use" if interrupted else "end_turn") + "\n")
        if interrupted:
            fh.write(user(now + 0.5, [{"type": "text", "text": "[Request interrupted by user]"}]) + "\n")


@pytest.fixture
def reverse(world, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    c = world.chat(provider=ReverseProvider())
    c.draft("Have Claude plan it in terminall, then Codex follows the plan in paperbell.")
    first, second = sorted(c.cards, key=lambda x: x.step)
    c.approve_chain(first.chain, drafts.CHAIN_STEPS, None)
    ok, _, card = c.approve(first.id)
    assert ok and c.send(card) == DELIVERED
    return c, first, second


def test_claude_can_be_the_earlier_step_and_a_background_shell_doesnt_hold_it(world, reverse):
    chat, first, second = reverse
    world.set_claude_status("busy")
    claude_answers(world, "1. Add an index. 2. Cache results.")
    world.store.refresh()
    assert chat.advance() == [] and "finish step 1" in second.note
    world.set_claude_status("shell")                 # the turn is over; a background command still runs
    world.store.refresh()
    assert chat.advance() == [(second, False)] and "1. Add an index. 2. Cache results." in second.prompt()


def test_an_interrupted_claude_step_hands_nothing_on(world, reverse):
    chat, first, second = reverse
    claude_answers(world, "1. Add an ind", interrupted=True)
    world.store.refresh()
    assert chat.advance() == [] and not second.input and "interrupted" in second.note


def test_a_cut_answer_waits_for_approval_even_in_an_automatic_chain(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, None)
    chat.send(first)
    codex_answers(world, "y" * (drafts.MAX_INPUT + 10))
    world.store.refresh()
    assert chat.advance() == [(second, False)] and second.state == AWAITING and "too long" in second.note


def test_a_session_in_a_parent_folder_is_offered_not_chosen(world, tmp_path, monkeypatch):
    """The user's Claude Code runs in ~/code, above terminall: it can take the card if the user picks it."""
    parent = str(tmp_path / "code")
    world.session_file.write_text(world.session_file.read_text().replace(world.roots["terminall"], parent))
    monkeypatch.setattr(world.store, "repo_candidates", lambda: [world.roots["terminall"]])   # a known repository
    world.store.refresh()
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    assert card.target is None and "folder above it" in card.note and [t.sid for t in card.choices] == [CLAUDE_SID]
    assert chat.choose_target(card.id, CLAUDE_SID) == {"ok": True} and card.state == AWAITING


def test_the_demo_runs_a_two_agent_chain_end_to_end(monkeypatch):
    """--demo: Codex in acme-api reviews, Claude in mobile-app implements; nothing reaches a real terminal."""
    from terminall import demo
    from terminall.agent import chat as chat_module
    from terminall.agent import dispatch as dispatch_module
    monkeypatch.setattr(demo, "ANSWER_AFTER", 0.2)
    monkeypatch.setattr(demo, "CODEX_FINISHES_AFTER", 0)
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    monkeypatch.setattr(dispatch_module, "SETTLE_READS", (0.05,) * 3)
    monkeypatch.setattr(dispatch_module, "LATE_READS", ())
    store, gw = demo.build_demo()
    try:
        store.refresh()
        chat = AgentChat(store, gw, ClaudeMessenger(store, gw), lambda: FakeProvider(), runner=Runner({}))
        chat.draft("In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends.")
        first, second = sorted(chat.cards, key=lambda c: c.step)
        assert (first.target.tty, second.target.tty) == ("ttys006", "ttys003")
        ok, _, now = chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
        assert ok and now == [first] and chat.send(first) == DELIVERED
        for _ in range(60):
            store.refresh()
            for card, auto in chat.advance():
                assert auto and chat.send(card) == DELIVERED
            if second.state == DELIVERED:
                break
            time.sleep(0.1)
        assert second.state == DELIVERED and demo.SIM_REPORT in second.sent_text
        assert gw.type_text("ttys001", "hi") == demo.REFUSED                   # the other demo sessions refuse
    finally:
        demo.remove_demo_files()


def test_the_chain_revision_follows_text_dependencies_and_sessions(world, chain):
    from dataclasses import replace
    chat, first, second = chain
    cards = [first, second]
    rev = drafts.chain_revision(cards)
    second.target = replace(second.target, tty="ttys077")            # another window
    assert drafts.chain_revision(cards) != rev
    second.target = replace(second.target, tty="ttys001")
    assert drafts.chain_revision(cards) == rev
    second.input = "an answer"                                         # answers aren't part of what was approved
    assert drafts.chain_revision(cards) == rev
    second.after = ""
    assert drafts.chain_revision(cards) != rev


# ---------------------------------------------------------------- delivery reconciliation
def test_a_late_record_makes_an_uncertain_card_delivered_without_sending_again(world):
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    late = []
    world.record = lambda tty, text: late.append(text)        # the session records the prompt only later
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == UNCERTAIN
    sends = len(world.gateway.calls)
    with open(world.claude_transcript, "a") as fh:
        fh.write(user(time.time(), late[0]) + "\n")
    world.store.request_history_rescan()
    world.store.refresh()
    assert chat.reconcile() == [card] and card.state == DELIVERED and "confirmed later" in card.note
    assert len(world.gateway.calls) == sends                   # reconciling typed nothing


def test_the_same_text_typed_earlier_by_hand_isnt_taken_as_delivery(world):
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    with open(world.claude_transcript, "a") as fh:            # the user sent exactly this text a minute ago
        fh.write(user(time.time() - 60, card.prompt()) + "\n")
    world.store.request_history_rescan()
    world.store.refresh()
    world.record = lambda tty, text: None                      # this time it never arrives
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == UNCERTAIN
    world.store.refresh()
    assert chat.reconcile() == [] and card.state == UNCERTAIN


def test_two_new_copies_of_the_prompt_are_ambiguous(world):
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    world.record = lambda tty, text: None
    ok, _, c = chat.approve(card.id)
    chat.send(c)
    with open(world.claude_transcript, "a") as fh:
        fh.write(user(time.time(), card.sent_text) + "\n" + user(time.time() + 1, card.sent_text) + "\n")
    world.store.request_history_rescan()
    world.store.refresh()
    assert chat.reconcile() == [] and "more than once" in card.note


def test_an_unlinked_codex_window_is_confirmed_once_its_history_appears(world, monkeypatch):
    chat = world.chat()
    chat.draft(REQUEST)
    card = cards_by_project(chat)["paperbell"]
    real = world.record
    pending = []
    world.record = lambda tty, text: pending.append((tty, text))     # Codex history isn't readable yet
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == UNCERTAIN
    real(*pending[0])                                                 # now its rollout shows the prompt
    world.store.request_history_rescan()
    world.store.refresh()
    assert chat.reconcile() == [card] and card.state == DELIVERED


def test_an_answer_ends_at_the_next_unrelated_prompt(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))
    ok, _, c = chat.approve(first.id)
    chat.send(c)
    codex_answers(world, "The report.")
    world.record("ttys002", "Something unrelated the user asked afterwards")
    codex_answers(world, "An unrelated answer.")
    world.store.refresh()
    assert chat.advance() == [(second, False)]
    assert "The report." in second.input and "unrelated" not in second.input


# ---------------------------------------------------------------- the request as written
class Recorder:
    def __init__(self):
        self.seen = []

    def plan(self, request, names):
        self.seen.append(request)
        return FakeProvider().plan(request, names)


def test_a_multiline_request_keeps_its_paragraphs_and_lists(world):
    rec = Recorder()
    chat = world.chat(provider=rec)
    request = ("Lütfen şunları yap:\r\n\r\n\r\n- terminall: komut paleti ekle   \n"
               "- paperbell: taslak aramasını iyileştir\x1b[201~\n\n")
    chat.draft(request)
    assert rec.seen == ["Lütfen şunları yap:\n\n- terminall: komut paleti ekle\n- paperbell: taslak aramasını iyileştir[201~"]
    assert sorted(cards_by_project(chat)) == ["paperbell", "terminall"]


def test_the_same_request_twice_is_listed_as_two_requests(world):
    chat = world.chat(provider=Recorder())
    chat.draft("terminall: add a palette")
    time.sleep(0.01)
    chat.draft("terminall: add a palette")
    first, second = chat.view()["requests"][-2:]
    assert first["text"] == second["text"] and first["time"] == second["time"] and first["ts"] != second["ts"]


def test_a_request_over_the_limit_is_refused_before_drafting(world):
    from terminall.agent.chat import MAX_REQUEST
    rec = Recorder()
    chat = world.chat(provider=rec)
    assert "error" not in chat.draft("terminall " + "x" * (MAX_REQUEST - 10))           # at the limit
    r = chat.draft("terminall " + "x" * MAX_REQUEST)
    assert "the limit is 4,000" in r["error"] and len(rec.seen) == 1



class Broken:
    """A provider that fails in a way drafting doesn't expect."""

    def plan(self, request, names):
        raise RuntimeError("secret detail that isn't saved")


def test_an_unexpected_drafting_failure_is_a_failure_and_says_so(world):
    chat = world.chat(provider=Broken())
    r = chat.draft("In terminall add a palette", "req-1")
    view = chat.view()
    assert "RuntimeError" in r["error"] and "secret" not in r["error"]
    assert view["drafted"]["req-1"] == {"ok": False, "error": r["error"]} and not view["drafting"]
    assert view["requests"][-1]["error"] == r["error"] and not view["cards"]


def test_each_request_ends_with_its_own_outcome(world):
    chat = world.chat()
    assert chat.draft("In terminall add a palette", "ok-1") == {"cards": 1, "questions": []}
    chat.draft("   ", "empty-1")
    drafted = chat.view()["drafted"]
    assert drafted["ok-1"] == {"ok": True, "error": ""} and drafted["empty-1"]["ok"] is False
    for i in range(12):
        chat.draft("   ", f"r{i}")
    assert list(chat.view()["drafted"]) == [f"r{i}" for i in range(4, 12)]       # only the latest few


# ---------------------------------------------------------------- the inbox: cards across restarts
from terminall.agent.inbox import Inbox                                       # noqa: E402


def restart(world, path, provider=None):
    """A new window: a fresh chat reading the same inbox file."""
    return world.chat(provider=provider, inbox=Inbox(str(path)))


def typed(world):
    return [c for c in world.gateway.calls if c[0] == "type" and c[2]]


def test_drafts_survive_a_restart_without_their_approval(world, tmp_path):
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    chat.edit(card.id, {"constraints": ["Keep / working"]})
    assert chat.approve(card.id)[0]                                   # approved, then terminALL stops before sending
    again = restart(world, path)
    back = cards_by_project(again)["terminall"]
    assert back.id == card.id and back.constraints == ["Keep / working"]
    assert back.state == AWAITING and back.approved == "" and typed(world) == []
    new = again.draft("Add tests to terminall")
    assert new["cards"] == 1 and len({c.id for c in again.cards}) == len(again.cards)   # no id clashes


def test_a_send_cut_short_by_a_restart_comes_back_uncertain_and_is_reconciled(world, tmp_path):
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    ok, _, c = chat.approve(card.id)

    def crash(tty, text):                                             # terminALL stops while typing
        raise SystemExit
    world.gateway.on_type = crash
    with pytest.raises(SystemExit):
        chat.dispatcher._dispatch(c)
    world.gateway.on_type = None
    saved = json.loads(path.read_text())
    assert next(x for x in saved["cards"] if x["id"] == card.id)["sending_text"] == card.prompt()
    again = restart(world, path)
    back = cards_by_project(again)["terminall"]
    assert back.state == UNCERTAIN and back.sent_text == card.prompt() and "stopped while sending" in back.note
    assert "choose Retry" in again.approve(back.id)[1]                                # never resent by itself
    with open(world.claude_transcript, "a") as fh:                    # the prompt did arrive
        fh.write(user(time.time(), back.sent_text) + "\n")
    world.store.request_history_rescan()
    world.store.refresh()
    assert again.reconcile() == [back] and back.state == DELIVERED and typed(world) == []


def test_a_delivered_card_stays_delivered_and_is_not_sent_again(world, tmp_path):
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path)
    chat.draft(REQUEST)
    card = cards_by_project(chat)["terminall"]
    ok, _, c = chat.approve(card.id)
    assert chat.send(c) == DELIVERED
    sends = len(typed(world))
    again = restart(world, path)
    world.store.refresh()
    again.reconcile(); again.advance(); again.view()
    assert cards_by_project(again)["terminall"].state == DELIVERED and len(typed(world)) == sends


def test_release_gate_a_restart_between_two_steps(world, tmp_path, monkeypatch):
    """Codex step sent, Claude step waiting, terminALL restarts: the exact Codex answer reaches only the
    right Claude draft, which still needs review, and nothing is sent twice."""
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path, ChainProvider())
    chat.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    first, second = sorted(chat.cards, key=lambda x: x.step)
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    assert chat.send(first) == DELIVERED
    sends = list(typed(world))
    again = restart(world, path, ChainProvider())
    one, two = sorted(again.cards, key=lambda x: x.step)
    assert (one.id, two.id, two.after) == (first.id, second.id, first.id) and one.state == DELIVERED
    assert two.state == drafts.WAITING and two.chain_mode == drafts.CHAIN_STEPS      # no longer automatic
    codex_answers(world, "The exact report.")
    world.store.refresh()
    assert again.advance() == [(two, False)] and two.input == "The exact report."
    assert two.state == AWAITING and typed(world) == sends                           # waits for review; nothing resent
    ok, _, c = again.approve(two.id)
    assert ok and again.send(c) == DELIVERED and len(typed(world)) == len(sends) + 1


def test_an_unreadable_inbox_is_set_aside_and_said(world, tmp_path):
    path = tmp_path / "agent-inbox.json"
    path.write_text("{ not json")
    inbox = Inbox(str(path))
    chat = world.chat(inbox=inbox)
    assert chat.cards == [] and "couldn't be read" in inbox.problems[0]
    assert (tmp_path / "agent-inbox.json.broken").read_text() == "{ not json" and not path.exists()


def test_the_demo_keeps_no_inbox(world):
    chat = world.chat(inbox=Inbox(None))
    chat.draft(REQUEST)
    chat.save()
    assert world.chat(inbox=Inbox(None)).cards == []


def test_a_step_whose_earlier_step_is_gone_keeps_waiting(world, tmp_path):
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path, ChainProvider())
    chat.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    first, second = sorted(chat.cards, key=lambda x: x.step)
    data = json.loads(path.read_text())
    data["cards"] = [c for c in data["cards"] if c["id"] != first.id]          # the earlier step was trimmed away
    path.write_text(json.dumps(data))
    again = restart(world, path, ChainProvider())
    (left,) = again.cards
    assert left.state == drafts.WAITING and "no longer kept" in left.note and not again.approve(left.id)[0]


def test_the_report_reads_a_broken_inbox_without_moving_it(tmp_path):
    path = tmp_path / "agent-inbox.json"
    path.write_text("{ broken")
    inbox = Inbox(str(path))
    assert inbox.load(read_only=True) == ([], []) and path.exists() and not (tmp_path / "agent-inbox.json.broken").exists()


# ---------------------------------------------------------------- choosing the session
def codex_joins_terminall(world, monkeypatch):
    """The Codex session now works in terminall too: two sessions there can take a terminall card."""
    monkeypatch.setattr(store_module, "working_dirs", lambda pids: {5100: world.roots["terminall"]})
    lines = world.rollout.read_text().splitlines()
    lines[0] = lines[0].replace(world.roots["paperbell"], world.roots["terminall"])
    world.rollout.write_text("\n".join(lines) + "\n")
    world.store._codex_cwd.clear()                                     # the folder of a known process is kept
    world.store._transcripts.pop(str(world.rollout), None)             # and so is the rollout's folder
    world.store.request_terminal_rescan()
    world.store.request_history_rescan()
    world.store.refresh()


def view_of(chat, card):
    return next(c for c in chat.view()["cards"] if c["id"] == card.id)


def test_routing_preselects_one_session_and_lists_what_tells_choices_apart(world, monkeypatch):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    v = view_of(chat, t)
    assert v["target"]["sid"] == CLAUDE_SID and v["target"]["available"] and v["retargetable"] and v["sessionHint"] == ""
    (choice,) = v["choices"]
    assert choice == {"sid": CLAUDE_SID, "name": "terminall-7", "provider": "Claude", "tty": "ttys001",
                      "folder": choice["folder"], "linked": True, "label": "Claude · terminall-7 (ttys001)"}
    assert choice["folder"].endswith("/code/terminall")

    codex_joins_terminall(world, monkeypatch)
    both = world.chat()
    both.draft("Add a command palette to Terminall.")
    card = both.cards[0]
    v = view_of(both, card)
    assert card.target is None and v["target"] is None and "2 Claude Code or Codex sessions" in card.note
    assert [(c["provider"], c["tty"]) for c in v["choices"]] == [("Claude", "ttys001"), ("Codex", "ttys002")]
    only_codex = drafts.new_card("terminall", "Review it")
    only_codex.agent = "codex"                                       # a step assigned to Codex offers Codex only
    drafts.route(only_codex, drafts.projects(world.store))
    assert [t.sid for t in only_codex.choices] == ["codex:5100"] and only_codex.target.sid == "codex:5100"


def test_with_no_session_the_field_says_what_to_open(world):
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    chat = world.chat()
    chat.draft(REQUEST)
    p = cards_by_project(chat)["paperbell"]
    v = view_of(chat, p)
    assert v["choices"] == [] and v["target"] is None
    assert v["sessionHint"] == "Open a Claude Code or Codex session in paperbell."
    p.agent = "codex"
    assert view_of(chat, p)["sessionHint"] == "Open a Codex session in paperbell."
    unknown = drafts.new_card("Nowhere", "Fix it")
    drafts.route(unknown, drafts.projects(world.store))
    chat.cards.append(unknown)
    assert view_of(chat, unknown)["sessionHint"] == "Choose the project first."


def test_a_session_that_opens_later_keeps_the_current_selection(world, monkeypatch):
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    assert card.target.sid == CLAUDE_SID
    codex_joins_terminall(world, monkeypatch)
    v = view_of(chat, card)
    assert card.target.sid == CLAUDE_SID and card.state == AWAITING and len(v["choices"]) == 2


def test_a_card_that_never_had_a_session_gets_the_only_one_that_opens(world):
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    chat = world.chat()
    chat.draft(REQUEST)
    p = cards_by_project(chat)["paperbell"]
    assert p.target is None
    world.codex_open = True
    world.store.request_terminal_rescan()
    world.store.refresh()
    chat.view()
    assert p.target.sid == "codex:5100" and p.state == AWAITING


def test_acceptance_switching_the_session_sends_only_to_the_chosen_one(world, monkeypatch, tmp_path):
    """A new draft shows the session routing chose; the user picks another open one, approves what the page
    shows, and only that session receives the prompt."""
    from terminall.desktop.bridge import Bridge
    from test_bridge import wait_until
    bridge = Bridge(world.store, world.gateway, runner=Runner({}), settings_path=str(tmp_path / "d.json"), keychain=MemoryKeychain())
    bridge.save_settings({"agent": {"enabled": True}})
    bridge._agent.dispatcher.sleep = lambda s: None
    bridge._agent.dispatcher.confirm_wait = 2
    bridge.agent_draft("Add a command palette to Terminall.")
    wait_until(lambda: len(bridge.agent_view()["cards"]) == 1)
    card = bridge.agent_view()["cards"][0]
    assert card["target"]["sid"] == CLAUDE_SID                                 # chosen automatically
    codex_joins_terminall(world, monkeypatch)
    assert bridge.agent_target(card["id"], "codex:5100") == {"ok": True}
    changed = bridge.agent_view()["cards"][0]
    assert changed["target"]["sid"] == "codex:5100" and changed["state"] == AWAITING
    assert changed["prompt"] == card["prompt"]                                 # the task itself is the same
    assert "changed" in bridge.agent_approve(card["id"], card["prompt"], CLAUDE_SID)["error"]   # a stale page
    assert bridge.agent_approve(card["id"], changed["prompt"], "codex:5100") == {"ok": True}
    wait_until(lambda: bridge.agent_view()["cards"][0]["state"] == DELIVERED)
    assert typed(world) == [("type", "ttys002", card["prompt"])]               # Claude received nothing
    assert "error" in bridge.agent_target(["not", "text"], 42)                 # untrusted input


def test_a_chosen_session_that_closes_is_marked_unavailable_and_never_replaced(world, monkeypatch):
    codex_joins_terminall(world, monkeypatch)
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    assert chat.choose_target(card.id, "codex:5100") == {"ok": True} and card.state == AWAITING
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    v = view_of(chat, card)
    assert v["target"]["sid"] == "codex:5100" and not v["target"]["available"] and "has closed" in v["target"]["lost"]
    assert [c["sid"] for c in v["choices"]] == [CLAUDE_SID]                    # the replacement on offer…
    assert card.target.sid == "codex:5100" and card.state == NEEDS_INPUT       # …is never picked for the user
    assert not chat.approve(card.id)[0]
    assert chat.choose_target(card.id, "codex:5100")["error"].startswith("That session can't take this card")
    assert chat.choose_target(card.id, CLAUDE_SID) == {"ok": True} and card.state == AWAITING
    assert view_of(chat, card)["target"]["available"]


def test_a_chosen_session_that_closes_after_approval_blocks_and_keeps_the_card(world, monkeypatch):
    codex_joins_terminall(world, monkeypatch)
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    chat.choose_target(card.id, "codex:5100")
    ok, _, approved = chat.approve(card.id, shown=(card.prompt(), "codex:5100"))
    assert ok
    world.codex_open = False
    world.store.request_terminal_rescan()
    world.store.refresh()
    assert chat.send(approved) == BLOCKED and "closed" in card.note and card.target.sid == "codex:5100"
    assert typed(world) == []                                                  # not sent to Claude instead


def claude_restarts(world, monkeypatch):
    """The Claude session is resumed in a new process: the same session id, another pid."""
    world.session_file.write_text(world.session_file.read_text().replace('"pid": 4242', '"pid": 4343'))
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {4343: ("ttys001", "claude")})
    world.store.refresh()


def test_a_restarted_session_with_the_same_id_must_be_chosen_again(world, monkeypatch):
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    claude_restarts(world, monkeypatch)
    v = view_of(chat, card)
    assert not v["target"]["available"] and "no longer the session" in v["target"]["lost"]
    assert card.state == NEEDS_INPUT and card.target.pid == 4242
    assert chat.choose_target(card.id, CLAUDE_SID) == {"ok": True} and card.target.pid == 4343
    assert card.state == AWAITING


def test_a_typed_card_stays_with_its_session(world):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    world.record = lambda tty, text: None
    ok, _, card = chat.approve(t.id)
    assert chat.send(card) == UNCERTAIN
    assert "stays with that session" in chat.choose_target(t.id, CLAUDE_SID)["error"]
    assert not view_of(chat, t)["retargetable"] and t.target.sid == CLAUDE_SID


def test_changing_a_steps_session_takes_the_chain_approval_back(world, chain, monkeypatch):
    chat, first, second = chain
    shown = chat.revision(first.chain)
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, shown)[0]
    claude_restarts(world, monkeypatch)
    chat.view()                                                                # step 2's session restarted
    assert "no longer the session" in second.target_lost
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))[1] == \
        "Choose a session for every step first."
    assert chat.choose_target(second.id, CLAUDE_SID) == {"ok": True}
    assert first.chain_mode == second.chain_mode == ""                         # the chain must be reviewed again
    assert chat.approve_chain(first.chain, drafts.CHAIN_AUTO, shown)[1].startswith("The chain changed")
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))[0]


def test_the_chosen_session_survives_a_restart(world, monkeypatch, tmp_path):
    codex_joins_terminall(world, monkeypatch)
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path)
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    assert chat.choose_target(card.id, "codex:5100") == {"ok": True}
    back = restart(world, path).cards[0]
    assert back.target.sid == "codex:5100" and back.state == AWAITING and back.approved == ""
    again = restart(world, path)
    assert view_of(again, again.cards[0])["target"]["sid"] == "codex:5100"   # not routed to another session


def test_a_chosen_parent_folder_session_stays_chosen_when_one_opens_in_the_project(world, tmp_path, monkeypatch):
    parent = str(tmp_path / "code")
    world.session_file.write_text(world.session_file.read_text().replace(world.roots["terminall"], parent))
    monkeypatch.setattr(world.store, "repo_candidates", lambda: [world.roots["terminall"]])
    world.store.refresh()
    chat = world.chat()
    chat.draft("Add a command palette to Terminall.")
    card = chat.cards[0]
    assert chat.choose_target(card.id, CLAUDE_SID) == {"ok": True}
    codex_joins_terminall(world, monkeypatch)                                  # a session opens in terminall itself
    v = view_of(chat, card)
    assert card.target.sid == CLAUDE_SID and v["target"]["available"] and card.state == AWAITING
    assert {c["sid"] for c in v["choices"]} == {CLAUDE_SID, "codex:5100"}
    assert next(c for c in v["choices"] if c["sid"] == CLAUDE_SID)["label"].endswith("/code")   # where it works
    assert chat.choose_target(card.id, "codex:5100") == {"ok": True}
    assert [c["sid"] for c in view_of(chat, card)["choices"]] == ["codex:5100"]   # the fallback is gone once left


def test_a_typed_card_keeps_its_delivery_flow_when_its_session_restarts(world, monkeypatch):
    chat = world.chat()
    chat.draft(REQUEST)
    t = cards_by_project(chat)["terminall"]
    record = world.record
    world.record = lambda tty, text: None
    ok, _, card = chat.approve(t.id)
    assert chat.send(card) == UNCERTAIN
    claude_restarts(world, monkeypatch)
    v = view_of(chat, t)
    assert t.state == UNCERTAIN and not v["target"]["available"] and v["retry"]       # shown, not changed
    record("ttys001", t.sent_text)                                             # the prompt shows up late
    world.store.refresh()
    assert chat.reconcile() == [t] and t.state == DELIVERED


# ---------------------------------------------------------------- chains: Ongoing until the last turn is over
def chain_view(chat):
    """The chains as the page gets them, by id."""
    chains = chat.view()["chains"]
    assert len({c["id"] for c in chains}) == len(chains)                       # each chain once
    return {c["id"]: c for c in chains}


def test_a_chain_is_ongoing_until_its_last_turn_is_over_then_completed(world, chain):
    chat, first, second = chain
    world.set_claude_status("idle")
    seen = lambda: chain_view(chat)[first.chain]
    c = seen()
    assert (c["status"], c["steps"], c["cards"], c["step"]) == ("ongoing", 2, [first.id, second.id], 1)
    assert c["reason"] == "Step 1 of 2: drafted, approve the chain to start it."
    assert c["title"] == "Write a report of improvements" and c["route"] == "paperbell (Codex) → terminall (Claude)"
    chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))
    assert seen()["reason"] == "Step 1 of 2: awaiting approval."
    ok, _, card = chat.approve(first.id)
    assert ok and chat.send(card) == DELIVERED
    world.store.refresh()
    chat.advance()
    assert seen()["reason"] == "Step 2 of 2: waiting for step 1's answer." and chat.complete() == []
    codex_answers(world, "The report.")
    world.store.refresh()
    assert chat.advance() == [(second, False)] and seen()["reason"] == "Step 2 of 2: awaiting approval."
    world.set_claude_status("busy")                  # read at the next refresh: it starts working once sent
    ok, _, card = chat.approve(second.id)
    assert ok and chat.send(card) == DELIVERED
    world.store.refresh()
    assert chat.complete() == [] and seen()["status"] == "ongoing"          # delivered, its turn still running
    assert seen()["reason"] == "All 2 steps delivered; waiting for terminall-7 to finish the last one."
    world.set_claude_status("idle")
    world.store.refresh()
    assert chat.complete() == [] and seen()["status"] == "ongoing"          # idle, but nothing written yet
    claude_answers(world, "Implemented the report.")
    world.store.refresh()
    assert chat.complete() == [second] and second.finished > 0
    c = seen()
    assert c["status"] == "completed" and c["reason"].startswith("All 2 steps delivered; the last one finished at ")
    assert chat.complete() == [] and len(chat.view()["chains"]) == 1
    assert chat.summary()["chains"] == []                                    # the header is unchanged


def test_blocked_uncertain_and_interrupted_chains_stay_ongoing(world, reverse):
    chat, first, second = reverse                     # Claude's plan, then Codex follows it
    claude_answers(world, "1. Add an ind", interrupted=True)
    world.store.refresh()
    chat.advance()
    assert chain_view(chat)[first.chain]["reason"] == "Step 2 of 2: waiting for step 1's answer."
    assert "interrupted" in second.note and chat.complete() == []

    chat2 = world.chat(provider=ReverseProvider())
    chat2.draft("Plan it in terminall, then follow it in paperbell.")
    a, b = sorted(chat2.cards, key=lambda x: x.step)
    chat2.approve_chain(a.chain, drafts.CHAIN_STEPS, None)
    world.gateway.front["ttys001"] = False                                   # Claude isn't in front: blocked
    ok, _, card = chat2.approve(a.id)
    assert ok and chat2.send(card) == BLOCKED
    assert chain_view(chat2)[a.chain]["reason"] == "Step 1 of 2: blocked."
    world.gateway.front["ttys001"] = True
    world.record = lambda tty, text: None                                    # the session never records it
    ok, _, card = chat2.approve(a.id)
    assert ok and chat2.send(card) == UNCERTAIN
    c = chain_view(chat2)[a.chain]
    assert (c["status"], c["reason"]) == ("ongoing", "Step 1 of 2: delivery uncertain.")


def finish_chain(world, chat, first, second):
    """Both steps delivered and the last one's turn over."""
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    assert chat.send(first) == DELIVERED
    codex_answers(world, "A report.")
    world.store.refresh()
    assert chat.advance() == [(second, True)] and chat.send(second) == DELIVERED


def test_an_interrupted_or_closed_last_turn_keeps_the_chain_ongoing(world, chain, monkeypatch):
    chat, first, second = chain
    finish_chain(world, chat, first, second)
    claude_answers(world, "Half don", interrupted=True)
    world.store.refresh()
    assert chat.complete() == []
    assert chain_view(chat)[first.chain]["reason"] == "All 2 steps delivered; the last one was interrupted in terminall-7."
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {})                # the Claude session closes
    world.store.refresh()
    assert chat.complete() == [] and chain_view(chat)[first.chain]["status"] == "ongoing"
    assert "closed before its last turn" in chain_view(chat)[first.chain]["reason"]


def test_a_completed_chain_stays_completed_after_a_restart_and_once_its_session_closes(world, tmp_path, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path, ChainProvider())
    chat.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    first, second = sorted(chat.cards, key=lambda x: x.step)
    finish_chain(world, chat, first, second)
    claude_answers(world, "Implemented.")
    world.store.refresh()
    assert chat.complete() == [second]
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {})                # Claude closes
    world.codex_open = False                                                    # and so does Codex
    world.store.request_terminal_rescan()
    world.store.refresh()
    assert chain_view(chat)[first.chain]["status"] == "completed"
    again = restart(world, path, ChainProvider())
    world.store.refresh()
    again.reconcile(); again.advance(); again.complete()
    assert chain_view(again)[first.chain]["status"] == "completed"


def test_a_chain_restored_without_its_earlier_steps_isnt_called_completed(world, tmp_path, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    path = tmp_path / "agent-inbox.json"
    chat = restart(world, path, ChainProvider())
    chat.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    first, second = sorted(chat.cards, key=lambda x: x.step)
    finish_chain(world, chat, first, second)
    saved = json.loads(path.read_text())
    saved["cards"] = [d for d in saved["cards"] if d["id"] != first.id]       # its first step is no longer kept
    path.write_text(json.dumps(saved))
    again = restart(world, path, ChainProvider())
    claude_answers(world, "Implemented.")                                       # the last turn is over now
    world.store.refresh()
    assert again.complete() == []
    c = chain_view(again)[first.chain]
    assert c["status"] == "ongoing" and "no longer kept" in c["reason"] and c["steps"] == 1

    finished = [dict(d, finished=1234.0) if d["id"] == second.id else d for d in saved["cards"]]
    path.write_text(json.dumps(dict(saved, cards=finished)))                    # completion was recorded before
    assert chain_view(restart(world, path, ChainProvider()))[first.chain]["status"] == "completed"


def test_cards_on_their_own_are_not_chains(world):
    chat = world.chat()
    chat.draft(REQUEST)
    assert chat.view()["chains"] == [] and len(chat.view()["cards"]) == 2


class FanOutProvider:
    """Codex writes a report in paperbell; then Claude in terminall and Codex in paperbell both act on it."""
    def plan(self, request, names):
        step = lambda project, agent, after, goal: {"project": project, "agent": agent, "after": after, "goal": goal,
                                                    "changes": [], "constraints": [], "acceptance": [],
                                                    "assumptions": [], "source": goal}
        return Plan([step("paperbell", "codex", -1, "Write a report"), step("terminall", "claude", 0, "Implement it here"),
                     step("paperbell", "codex", 0, "Implement it there")], [])


def test_a_chain_whose_steps_share_an_answer_completes_once_each_last_step_has_finished(world, monkeypatch):
    from terminall.agent import chat as chat_module
    monkeypatch.setattr(chat_module, "SETTLED", 0)
    chat = world.chat(provider=FanOutProvider())
    chat.draft("Codex reports on paperbell, then Claude and Codex both act on it.")
    report, here, there = sorted(chat.cards, key=lambda c: (c.step, c.project != "terminall"))
    assert (here.step, there.step, here.after, there.after) == (2, 2, report.id, report.id)
    assert chain_view(chat)[report.chain]["reason"] == "Step 1 of 3: drafted, approve the chain to start it."
    chat.approve_chain(report.chain, drafts.CHAIN_AUTO, chat.revision(report.chain))
    assert chat.send(report) == DELIVERED
    codex_answers(world, "The report.")
    world.store.refresh()
    ready = chat.advance()
    assert sorted(c.id for c, auto in ready if auto) == sorted([here.id, there.id])
    assert chat.send(here) == DELIVERED and chat.send(there) == DELIVERED
    claude_answers(world, "Done here.")
    world.store.refresh()
    assert chat.complete() == [here] and chain_view(chat)[report.chain]["status"] == "ongoing"   # one end still runs
    codex_answers(world, "Done there.")
    world.store.refresh()
    assert chat.complete() == [there] and chain_view(chat)[report.chain]["status"] == "completed"


# ---------------------------------------------------------------- approvals pause while a chain is under way
def second_chain(chat, first):
    """Another chain like the fixture's, drafted after it: what a second approval would start."""
    chat.draft("Have Codex write a report for paperbell, then have Claude implement it in terminall.")
    return sorted((c for c in chat.cards if c.chain and c.chain != first.chain), key=lambda c: c.step)


def paused(chat):
    return chat.view()["paused"]


def test_approvals_pause_while_a_step_runs_and_come_back_when_the_chain_needs_you(world, chain):
    chat, first, second = chain
    other, _ = second_chain(chat, first)
    assert paused(chat) is None                                                  # drafted, approved: not under way
    assert chat.approve_chain(first.chain, drafts.CHAIN_STEPS, chat.revision(first.chain))[0]
    assert paused(chat) is None
    ok, _, card = chat.approve(first.id)
    p = paused(chat)
    assert ok and (p["chain"], p["step"], p["steps"]) == (first.chain, 1, 2) and "step 1 of 2" in p["reason"]
    ok, why, _ = chat.approve_chain(other.chain, drafts.CHAIN_AUTO, chat.revision(other.chain))   # a stale click
    assert not ok and why == p["reason"] and other.chain_mode == ""
    assert chat.send(card) == DELIVERED
    world.store.refresh()
    assert chat.advance() == [] and paused(chat)["step"] == 1                    # its turn is still going
    assert not chat.approve_chain(other.chain, drafts.CHAIN_STEPS, chat.revision(other.chain))[0]
    codex_answers(world, "The report.")
    world.store.refresh()
    assert chat.advance() == [(second, False)] and paused(chat) is None          # step 2 waits for your approval
    world.set_claude_status("busy")
    ok, _, card = chat.approve(second.id)
    assert ok and chat.send(card) == DELIVERED and paused(chat)["step"] == 2     # the last turn is going
    world.store.refresh()
    chat.complete()
    assert paused(chat)["step"] == 2
    world.set_claude_status("idle")
    claude_answers(world, "Implemented the report.")
    world.store.refresh()
    assert chat.complete() == [second] and paused(chat) is None                  # finished
    assert chat.approve_chain(other.chain, drafts.CHAIN_AUTO, chat.revision(other.chain))[0]


def test_an_automatic_chain_keeps_approvals_paused_through_its_handoff(world, chain):
    chat, first, second = chain
    other, _ = second_chain(chat, first)
    chat.approve_chain(other.chain, drafts.CHAIN_STEPS, chat.revision(other.chain))
    ok, _, now = chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    assert ok and now == [first] and paused(chat)["step"] == 1
    assert chat.send(first) == DELIVERED and paused(chat)["step"] == 1
    codex_answers(world, "A short report.")
    world.store.refresh()
    assert paused(chat)["step"] == 1                         # answered, not handed on yet: no gap to slip into
    assert not chat.approve(other.id)[0] and other.state == AWAITING
    assert chat.advance() == [(second, True)] and paused(chat)["step"] == 2
    assert chat.approve_ready() == [] and other.state == AWAITING


def test_a_chain_that_stops_for_you_doesnt_keep_approvals_paused(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    world.gateway.menu["ttys002"] = True                     # Codex asks something: step 1 is blocked
    assert chat.send(first) == BLOCKED and paused(chat) is None
    world.gateway.menu["ttys002"] = False
    first.state = AWAITING
    ok, _, card = chat.approve(first.id)
    assert ok and chat.send(card) == DELIVERED and paused(chat) is not None
    codex_answers(world, "Half a rep", aborted=True)
    world.store.refresh()
    assert chat.advance() == [] and "interrupted" in second.note and paused(chat) is None


def test_a_step_whose_prompt_left_its_sessions_record_doesnt_keep_approvals_paused(world, chain):
    chat, first, second = chain
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))
    assert chat.send(first) == DELIVERED and paused(chat) is not None
    kept = [ln for ln in world.rollout.read_text().splitlines() if "UserMessage" not in ln]
    world.rollout.write_text("\n".join(kept) + "\n")         # the record was rewritten without the prompt
    world.store.request_history_rescan()
    world.store.refresh()
    assert chat.advance() == [] and "Waiting to find step 1's prompt" in second.note and paused(chat) is None


def test_approve_all_admits_one_chain_step_and_stops_there(world, chain):
    chat, first, second = chain
    other, _ = second_chain(chat, first)
    for c in (first, other):
        chat.approve_chain(c.chain, drafts.CHAIN_STEPS, chat.revision(c.chain))
    approved = chat.approve_ready()
    assert len(approved) == 1 and {first.state, other.state} == {drafts.SENDING, AWAITING}
    assert chat.paused()["chain"] == approved[0].chain


def test_the_window_gets_the_pause_and_a_bulk_approval_says_why_nothing_went(world, tmp_path, chain):
    chat, first, second = chain
    other, _ = second_chain(chat, first)
    chat.approve_chain(other.chain, drafts.CHAIN_STEPS, chat.revision(other.chain))
    chat.approve_chain(first.chain, drafts.CHAIN_AUTO, chat.revision(first.chain))   # step 1 now on its way
    from terminall.desktop.bridge import Bridge
    bridge = Bridge(world.store, world.gateway, runner=Runner({}), settings_path=str(tmp_path / "d.json"),
                    keychain=MemoryKeychain())
    bridge._agent = chat
    r = bridge.agent_approve_ready([[other.id, other.prompt(), other.target.sid]])
    assert r["approved"] == 0 and r["error"].startswith("Approvals are paused while step 1 of 2")
    assert bridge.agent_approve(other.id, other.prompt(), other.target.sid)["error"] == r["error"]
