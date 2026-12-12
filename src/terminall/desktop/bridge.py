"""The calls the desktop app's page can make (`pywebview.api.*`), with no window code in it.

The page never acts on a terminal itself: it hands the selected row's key and the typed text to
these methods, which go through the same two-step senders and command runner as the terminal
interface. Keys coming from the page are looked up in the store again on every call.

pywebview exposes an object's public attributes to the page, so everything that isn't meant to be
called from it starts with an underscore."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import threading
import time
import uuid
from typing import Callable

from .. import config, presets as presets_module, timeline, viewmodel, worktrees
from ..library import Library, render as render_entry
from ..agent import drafts as agent_drafts, missions
from ..agent.chat import AgentChat
from ..agent.inbox import Inbox
from ..agent.keychain import Keychain
from ..agent.runs import Runner, demo_runner
from ..agent.missions import ASK_EACH, MAX_INSTRUCTIONS, ON_ITS_OWN
from ..agent.types import AgentTypes
from ..agent.protocol import MAX_DESCRIPTION
from ..agent.supervisor import Agents, ScriptedSupervisor
from ..agent.providers import (AnthropicProvider, ClaudeCodeProvider, CodexProvider, FakeProvider, cli_version,
                               system_prompt)
from ..answering import Answerer
from ..changes import ChangedFile, collect_changes, scope_for
from ..claude.questions import answerable
from ..claude.session import AGENT_LABEL, RAW_WAITING
from ..commands import CommandRunner, Selection
from ..completion import complete, display_name
from ..config import HOME
from ..formatting import one_line, short_path
from ..messaging import ClaudeMessenger, Outcome, Step, TerminalMessenger, clean_command
from ..store import Store, instance_process, is_terminal_key, terminal_key
from ..system.terminal_app import TerminalGateway
from . import settings as desktop_settings
from .tags import Tags
from .voice import LOCALES as VOICE_LOCALES, Voice

NEW_WINDOW_WAIT = 30     # seconds to wait for a window opened with /create to show up as a row
TAG_CLEANUP_EVERY = 120  # seconds between checks for shells and Codex windows that exited (their tags go)
COMMAND_HINT = "Command  (/)  ·  Tab: complete"
# Session types a new worktree can be opened with, as TerminalGateway.open_window's mode and the form's label.
WORKTREE_KINDS = [["terminal", "Terminal"], ["claude", "Claude Code"], ["codex", "Codex"]]
WORKTREE_JOBS_KEPT = 20  # finished worktree requests remembered, so a repeat of one never runs it again


class Bridge:
    def __init__(self, store: Store, gateway: TerminalGateway, on_restart: Callable[[], None] | None = None,
                 settings_path: str | None = None, config_base: dict | None = None,
                 locked: dict | None = None, keychain: Keychain | None = None, agent_demo: bool = False,
                 library_path: str | None = None, presets_path: str | None = None, inbox_path: str | None = None,
                 runner: Runner | None = None, tags_path: str | None = None, agent_types_path: str | None = None,
                 voice: Voice | None = None):
        """settings_path: where the window's settings are saved; None keeps changes until the window closes.
        config_base: the notification and alert settings from config.toml and the command line
        (settings.config_values()), which the window's own changes are applied on top of; None leaves
        config alone. locked: "section.key" -> value, settings the command line fixed for this run.
        voice: the window's voice input (window.py makes it); without one every recording is unavailable."""
        self._store = store
        self._gateway = gateway
        self._claude = ClaudeMessenger(store, gateway)
        self._terminal = TerminalMessenger(store, gateway, own_tty=store.own_tty)
        self._commands = CommandRunner(store, gateway, own_tty=store.own_tty)
        self._answerer = Answerer(store, gateway)
        # General Agent Chat. Without a keychain (tests, the demo) no key is ever read or saved; the demo
        # always drafts with the built-in splitter.
        self._keychain = keychain
        self._agent_demo = agent_demo
        # background runs: the demo's are scripted and start nothing
        self._agent = AgentChat(store, gateway, self._claude, self._agent_provider,
                                rules=lambda: self._agent_settings().get("rules", ""), inbox=Inbox(inbox_path),
                                runner=demo_runner() if agent_demo else runner)
        # agents: something you want done, worked on step by step; each is of an agent type (built-in or yours)
        self._agent_types = AgentTypes(agent_types_path)
        self._agents = Agents(self._agent, self._agent_supervisor, types=self._agent_types)
        self._on_restart = on_restart
        self._voice = voice if voice is not None else Voice()
        self._lock = threading.Lock()
        self._notices: list[dict] = []
        self._replying: set[str] = set()       # sessions a reply from the Replies view is being typed into
        # the library and the presets are saved next to the window's settings; without a path (tests,
        # the demo) they last until the window closes. Loaded after the notices exist: a bad file is one.
        self._library = Library(library_path)
        self._presets = presets_module.Presets(presets_path, desktop_settings.clean_layout)
        for p in self._library.problems + self._presets.problems:
            self._notice_text(p, title="Library", severity="warning", timeout=10)
        self._tags = Tags(tags_path)
        for p in self._agent_types.problems:
            self._notice_text(p, title="Agent types", severity="warning", timeout=12)
        for p in self._tags.problems:
            self._notice_text(p, title="Tags", severity="warning", timeout=12)
        self._tags_checked = 0.0
        self._tags_problem = ""
        self._inbox_told = 0                           # inbox problems already shown
        self._tell_inbox_problems()
        self._select_tty: tuple[str, float] | None = None
        self._worktree_jobs: dict[str, dict] = {}      # "Create worktree and open session" requests, by the page's id
        self._changed: dict[str, ChangedFile] = {}     # files of the last git changes list, by the key the page sends
        self._diffs: dict[str, dict] = {}              # their opened views
        self._changes_run = 0
        self._settings_path = settings_path
        self._settings, problems = desktop_settings.load(settings_path)
        for p in problems:
            self._notice_text(p, title="Window settings", severity="warning", timeout=12)
        self._config_base = config_base
        self._locked = dict(locked or {})
        if config_base is not None:
            self._settings["overrides"] = desktop_settings.prune(self._settings["overrides"], config_base)
            desktop_settings.apply_overrides(config_base, self._settings["overrides"], self._locked)

    # ------------------------------------------------------------------ reading
    def state(self, view: dict | None = None) -> dict:
        """Everything the page draws, plus notices that arrived since the last call."""
        view = view or {}
        flags = (bool(view.get("includeClosed")), view.get("filesAll", True) is not False,
                 view.get("feedAll", True) is not False)
        attention = view.get("attention") is True
        tags = self._tags.chips()
        with self._store.lock:
            keep = self._pending_keys()
            out = viewmodel.state(self._store, _text(view.get("selected")) or None, *flags,
                                  attention=attention, keep=keep, tags=tags)
            new_row = self._new_window_row(out["sessions"]["rows"])
            if new_row:
                out = viewmodel.state(self._store, new_row, *flags, attention=attention, keep=keep | {new_row},
                                      tags=tags)
            out["fields"] = self._field_titles(out["selected"])
        out["agent"] = self._agent.summary() if self._agent_settings()["enabled"] else None
        with self._lock:
            out["notices"], self._notices = self._notices, []
        return out

    def palette(self) -> list[dict]:
        """Projects, sessions and terminals for the command palette (the page adds its actions)."""
        with self._store.lock:
            items = viewmodel.palette(self._store)
            pending = self._pending_keys()
        for item in items:
            item["pending"] = item["key"] in pending and item["kind"] != "project"
        return items

    def timeline(self, selected: str | None, query: str = "", everything: bool = False) -> dict:
        """The timeline of the selected row, or of every session with `everything`, filtered by `query`."""
        key = None if everything is True else (_text(selected) or None)
        return timeline.query(self._store, key, _text(query)[:200])

    def complete(self, selected: str | None, text: str) -> list[dict]:
        """Tab in the command field: every line the text can be completed to."""
        sel = self._selection(_text(selected))
        return [{"value": c, "label": display_name(c)} for c in complete(_text(text), sel.folder)]

    def replies(self, selected: str | None) -> dict:
        """The replies view of a Claude session (the page asks again while it is open), with what its
        composer can do: it sends to this session only, whichever row the dashboard has selected."""
        selected = _text(selected)
        with self._store.lock:
            data = viewmodel.replies(self._store, selected)
            if data:
                data["composer"] = self._reply_composer(selected)
        if data:
            return data
        if is_terminal_key(selected):
            return {"error": "Terminals have no replies view — the screen is in the Details panel"}
        return {"error": "Select a Claude session to see its replies"}

    def question(self, selected: str | None) -> dict:
        """The question the selected session shows on screen (the page asks again while it is open)."""
        selected = _text(selected)
        with self._store.lock:
            data = viewmodel.question(self._store, selected)
            s = self._store.find_session(selected)
        q = self._store.find_question(selected) if data else None
        if data and s and q and not answerable(s.agent, q):
            why = f" ({q.note})" if q.note else ""
            return {"error": f"{s.name} is asking: {q.prompt or q.title} — terminALL can't answer this "
                             f"{AGENT_LABEL.get(s.agent, s.agent)} prompt{why}; /focus opens its window"}
        if data:
            return data
        if s and s.live and s.status == RAW_WAITING:
            return {"error": f"{s.name} is waiting for an answer, but terminALL can't read its question here "
                             "(only Terminal.app tabs can be read) — /focus opens its window"}
        return {"error": f"{s.name if s else 'This row'} isn't asking anything right now"}

    def answer(self, selected: str | None, fingerprint: str, row: int, text: str = "") -> dict:
        """Picks a choice of the question the page showed (the page asked for confirmation first)."""
        selected = _text(selected)
        with self._store.lock:
            s = self._store.find_session(selected)
            q = self._store.find_question(selected)
        if not q or q.fingerprint != _text(fingerprint):
            return {"error": "The question on screen changed — not answered. Check it and pick again."}
        if isinstance(row, bool) or not isinstance(row, int):
            return {"error": "No such choice"}
        self._perform(self._answerer.answer(s, q, row, _text(text)))
        return {"ok": True}

    def changes(self, selected: str | None, all_repos: bool = False) -> dict:
        """The git changes view's file list: the selected row's repos, or every open session's."""
        all_repos = all_repos is True
        label, roots, edits = scope_for(self._store, _text(selected) or None, all_repos)
        files = collect_changes(self._store, roots, edits)
        with self._lock:
            self._changes_run += 1
            keys = {id(f): f"{self._changes_run}:{i}" for i, f in enumerate(files)}
            self._changed = {keys[id(f)]: f for f in files}
            self._diffs = {}
        return viewmodel.changes(label, files, keys, all_repos)

    def change(self, key: str) -> dict:
        """One file of the last list: its diff, or its contents when it has none. Only files that list
        named can be opened."""
        key = _text(key)
        with self._lock:
            f, view = self._changed.get(key), self._diffs.get(key)
        if view:
            return view
        if not f:
            return {"error": "That file is no longer in the list — press t or reopen the view"}
        view = viewmodel.change(f)
        with self._lock:
            if self._changed.get(key) is f:
                self._diffs[key] = view
        return view

    def settings(self) -> dict:
        """The window's settings, the defaults to reset to, and the limits the editor works within."""
        with self._lock:
            current = json_copy(self._settings)
        return {
            "settings": current,
            "defaults": desktop_settings.defaults(),
            "themes": desktop_settings.THEMES, "dataFonts": desktop_settings.DATA_FONTS,
            "fontSizes": desktop_settings.FONT_SIZES,
            "grid": {"columns": desktop_settings.GRID_COLUMNS, "rows": desktop_settings.GRID_ROWS,
                     "minWidth": desktop_settings.MIN_WIDTH, "minHeight": desktop_settings.MIN_HEIGHT},
            "columns": {"sessions": viewmodel.SESSION_COLUMNS, "files": viewmodel.FILE_COLUMNS,
                        "commits": viewmodel.COMMIT_COLUMNS},
            "savedTo": short_path(self._settings_path) if self._settings_path else "",
            "options": (desktop_settings.describe_options(self._config_base, self._locked)
                        if self._config_base is not None else {}),
            "sounds": desktop_settings.sounds(),
            "voice": {"locales": [{"id": k, "label": v} for k, v in VOICE_LOCALES.items()],
                      "modes": list(desktop_settings.VOICE_MODES)},
        }

    def _background(self) -> str:
        with self._lock:
            return desktop_settings.background(self._settings)

    def save_settings(self, data) -> dict:
        """Checks and saves settings from the page; returns what was kept (anything invalid is dropped)."""
        try:
            saved, problems = desktop_settings.save(self._settings_path, data, self._config_base)
        except OSError as e:
            return {"error": f"Couldn't save the settings: {e.strerror or e}"}
        with self._lock:
            self._settings = saved
            if self._config_base is not None:
                desktop_settings.apply_overrides(self._config_base, saved["overrides"], self._locked)
        return {"settings": json_copy(saved), "problems": problems}

    # ------------------------------------------------------------------ voice input
    # A recording only ever gives text back to the page, which puts it in a field: nothing is sent or typed
    # from here, and what was said isn't kept, shown in a notice or logged.
    def voice_start(self, locale: str = "") -> dict:
        """Starts listening in `locale` ("en-US" or "tr-TR"; empty: the language in Settings). Returns at once
        with the new recording's state; a recording still running is cancelled."""
        locale = _text(locale)
        if not locale:
            with self._lock:
                locale = self._settings.get("voice_locale", desktop_settings.DEFAULT_VOICE["voice_locale"])
        return self._voice.start(locale)

    def voice_stop(self, recording: str) -> dict:
        """Stops listening; the text follows in voice_state once the last words are in."""
        return self._voice.stop(_text(recording))

    def voice_cancel(self, recording: str) -> dict:
        """Stops listening and drops what was heard."""
        return self._voice.cancel(_text(recording))

    def voice_state(self, recording: str) -> dict:
        return self._voice.state(_text(recording))

    # ------------------------------------------------------------------ tags
    def _catalog(self) -> list[dict]:
        """Every tag with how many sessions it is on and its colour (tone)."""
        return [{**t, "tone": viewmodel.tag_tone(t["id"])} for t in self._tags.catalog()]

    def tags_view(self) -> dict:
        """Every tag and how many sessions it is on (Settings › Tags)."""
        return {"tags": self._catalog(), "saved": bool(self._tags.path)}

    def tag_create(self, name: str) -> dict:
        tag, why = self._tags.create(name)
        out = {"tags": self._catalog()}
        return {**out, "error": why} if why else {**out, "id": tag.id}

    def tag_rename(self, tag_id: str, name: str) -> dict:
        why = self._tags.rename(_text(tag_id), name)
        out = {"tags": self._catalog()}
        return {**out, "error": why} if why else out

    def tag_delete(self, tag_id: str) -> dict:
        """Deletes a tag and takes it off every session it is on, listed on the dashboard or not."""
        removed, why = self._tags.delete(_text(tag_id))
        out = {"tags": self._catalog()}
        return {**out, "error": why} if why else {**out, "removed": removed}

    def tag_assignments(self, include_closed: bool = False) -> dict:
        """Settings › Tags: every tag, and every session and terminal with the tags it has (closed sessions
        too with include_closed). A row's owner goes back with session_tags_save()."""
        tags = self._tags.chips()
        with self._store.lock:
            rows = viewmodel.tag_roster(self._store, tags, include_closed is True)
        return {"tags": self._catalog(), "rows": rows}

    def session_tags(self, key: str | None) -> dict:
        """The tag menu of one row: who its tags belong to (the page sends that back when saving) and every
        tag, checked when the row has it."""
        key = _text(key)
        with self._store.lock:
            owner = self._store.tag_owner(key)
            name = self._row_name(key)
        if not owner:
            return {"error": "Select a Claude Code, Codex or terminal row to tag it."}
        on = set(self._tags.of(owner[0]))
        return {"key": key, "owner": owner[0], "name": name, "durable": owner[1],
                "tags": [{**t, "on": t["id"] in on} for t in self._catalog()]}

    def session_tags_save(self, key: str | None, owner: str, tag_ids) -> dict:
        """Saves the picker's checklist for the row it was opened for. The owner the picker was given must
        still be that row's, unless it is a session or thread id, which stays the same session wherever its
        row is: a terminal or window that was replaced meanwhile never gets another one's tags."""
        key, owner = _text(key), _text(owner)
        with self._store.lock:
            now = self._store.tag_owner(key)
            if now and now[0] == owner:
                durable = now[1]
            elif any(s.tag_owner == owner and s.tag_durable and not instance_process(owner)
                     for s in self._store.sessions):
                durable = True
            else:
                return {"error": "That row changed while its tags were open (its window closed or was replaced) "
                                 "— nothing was saved. Open its tags again."}
            name = self._row_name(key)
        why = self._tags.assign(owner, tag_ids if isinstance(tag_ids, list) else [], durable)
        if why:
            return {"error": why}
        on = set(self._tags.of(owner))
        return {"names": [t["name"] for t in self._tags.catalog() if t["id"] in on], "on": self._tags.of(owner),
                "name": name}

    def _row_name(self, key: str) -> str:
        """A row's name for messages (store lock held)."""
        t = self._store.find_terminal(key)
        if t:
            return f"⌨ {t['label']}"
        s = self._store.find_session(key)
        return s.name if s else "this row"

    def _tags_tick(self) -> None:
        """After a refresh (the window's refresh thread, never with a lock held): a Codex window whose thread
        became known for sure hands its tags to the thread, and now and then the tags of shells and Codex
        windows that exited are dropped. A failed ps drops nothing."""
        with self._store.lock:
            adoptions = dict(self._store.codex_adoptions)
        problems = [self._tags.adopt(window, thread) for window, thread in adoptions.items()]
        if time.time() - self._tags_checked >= TAG_CLEANUP_EVERY:
            self._tags_checked = time.time()
            owners = [o for o in self._tags.owners() if instance_process(o)]
            alive = self._store.running_instances(owners) if owners else set()
            if alive is not None:
                problems.append(self._tags.forget([o for o in owners if o not in alive]))
        problem = next((p for p in problems if p), "")
        if problem and problem != self._tags_problem:          # told once, not on every refresh
            self._notice_text(problem, title="Tags", severity="error", timeout=10)
        self._tags_problem = problem

    # ------------------------------------------------------------------ library
    def library_launch_chain(self, entry_id: str, values, root: str) -> dict:
        """Makes fresh task cards from a chain template for the project at `root` (General Agent Chat shows
        them, unapproved). Nothing is sent."""
        if not self._agent_settings()["enabled"]:
            return {"error": "Turn on General Agent Chat in Settings › Agent first."}
        steps, missing, error = self._library.chain_steps(_text(entry_id), values if isinstance(values, dict) else {})
        if error:
            return {"error": error}
        if missing:
            return {"error": "Fill in: " + ", ".join(missing)}
        entry = self._library.find(_text(entry_id))
        return self._agent.launch_chain(steps, _text(root), f"From the library: {entry.name}")

    def library_view(self) -> dict:
        with self._store.lock:
            projects = [{"root": p.root, "name": p.name, "path": short_path(p.root), "label": f"{p.name} — {short_path(p.root)}"}
                        for p in agent_drafts.projects(self._store)]
        return {"entries": self._library.view(), "saved": bool(self._library.path), "projects": projects,
                "agent": self._agent_settings()["enabled"]}

    def library_save(self, entry) -> dict:
        saved, why = self._library.put(entry)
        if not saved:
            return {"error": why}
        return {"id": saved.id, "error": why} if why else {"id": saved.id}

    def library_delete(self, entry_id: str) -> dict:
        why = self._library.delete(_text(entry_id))
        return {"error": why} if why else {"ok": True}

    def library_preview(self, entry_id: str, values) -> dict:
        """Exactly the line using the entry would put in the message field, and what still needs a value."""
        entry = self._library.find(_text(entry_id))
        if not entry:
            return {"error": "No such entry."}
        if entry.kind == "chain":
            return {"error": "A chain makes task cards in General Agent Chat; it doesn't go into the message field."}
        text, missing = render_entry(entry.text, values if isinstance(values, dict) else {})
        return {"text": text, "missing": missing}

    def library_stage(self, entry_id: str, values, selected: str | None) -> dict:
        """The entry's text with its parameters filled in, checked against the selected row: the page
        puts it in the message field, where the usual two Enters send it. Nothing is typed here."""
        entry = self._library.find(_text(entry_id))
        if not entry:
            return {"error": "No such entry."}
        text, missing = render_entry(entry.text, values if isinstance(values, dict) else {})
        if missing:
            return {"error": "Fill in: " + ", ".join(missing), "missing": missing}
        selected = _text(selected)
        with self._store.lock:
            terminal = self._store.find_terminal(selected)
            session = self._store.find_session(selected)
        if entry.kind not in ("prompt", "command"):        # a chain: only ever cards, never the message field
            return {"error": "A chain makes task cards in General Agent Chat; it doesn't go into the message field."}
        if entry.kind == "command" and not terminal:
            return {"error": "This is a shell command: select a terminal row for it (a Claude or Codex session "
                             "would read it as a prompt)."}
        if entry.kind == "prompt" and not (session and session.live):
            return {"error": "This is a prompt: select an open Claude Code or Codex session (a terminal would run "
                             "it as a command)."}
        target = f"⌨ {terminal['label']}" if terminal else session.name
        return {"text": text, "target": target}

    # ------------------------------------------------------------------ presets
    def presets_view(self) -> dict:
        with self._store.lock:
            plans = {p.id: presets_module.plan(self._store, p) for p in self._presets.presets}
        return {"presets": self._presets.view(), "plans": plans, "saved": bool(self._presets.path)}

    def preset_save(self, data) -> dict:
        preset, why = presets_module.check(data, desktop_settings.clean_layout)
        if not preset:
            return {"error": why}
        why = self._presets.put(preset)
        return {"id": preset.id, "error": why} if why else {"id": preset.id}

    def preset_from_current(self, name: str, with_layout: bool = False) -> dict:
        with self._lock:
            layout = json_copy(self._settings["layout"]) if with_layout is True else None
        with self._store.lock:
            preset = presets_module.from_store(self._store, _text(name), layout)
        if not preset.items:
            return {"error": "Nothing is open to save."}
        why = self._presets.put(preset)
        return {"id": preset.id, "error": why} if why else {"id": preset.id}

    def preset_delete(self, preset_id: str) -> dict:
        why = self._presets.delete(_text(preset_id))
        return {"error": why} if why else {"ok": True}

    def preset_open(self, preset_id: str, apply_layout: bool = False) -> dict:
        """Opens what the preset's plan says to open (the plan is made again now, so a window opened in
        the meantime is reused). Returns a result per item; one failure doesn't stop the others."""
        preset = self._presets.find(_text(preset_id))
        if not preset:
            return {"error": "No such preset."}
        with self._store.lock:
            rows = presets_module.plan(self._store, preset)
        results = presets_module.launch(self._gateway, rows, preset)
        self._store.request_terminal_rescan()
        layout = None
        if apply_layout is True and preset.layout:
            with self._lock:
                current = json_copy(self._settings)
            current["layout"] = preset.layout
            saved = self.save_settings(current)
            layout = saved.get("settings", {}).get("layout")
        for r in results:
            if r["result"] == "failed":
                self._notice_text(f"{preset.name}: {r['kindLabel']} in {short_path(r['folder'])} — {r['why']}",
                                  title="Preset", severity="error", timeout=10)
        return {"results": results, "layout": layout}

    # ------------------------------------------------------------------ new worktree and session
    def worktree_preview(self, selected: str | None) -> dict:
        """What "Create worktree and open session" would start from, for the row the page captured. Writes
        nothing. {key, name, kind, folder, preview (worktrees.preview), kinds, demo} or {error}."""
        key = _text(selected)
        row = self._worktree_row(key)
        if not row:
            return {"error": "Select a session or terminal first: the new worktree starts from its folder."}
        if not row["folder"]:
            return {"error": f"{row['name']} has no folder to start a worktree from."}
        p = _demo_worktree_preview(row["folder"]) if self._agent_demo else worktrees.preview(row["folder"])
        if not p["ok"]:
            return {"error": p["error"]}
        return {**row, "key": key, "preview": p, "kinds": WORKTREE_KINDS, "demo": self._agent_demo}

    def worktree_create(self, selected: str | None, request: str, source: str, base: str, branch: str,
                        destination: str, kind: str) -> dict:
        """Creates the worktree, then opens a `kind` session in it, on a thread. `request` is the page's id for
        this confirmation: sending it again (a double click) returns the same request and does nothing new.
        The source is looked up again from the row; it must still be the checkout the form showed.
        Returns {started, request} or {error}; worktree_result(request) follows it."""
        req, kind = _text(request), _text(kind)
        if not req:
            return {"error": "Open the form again."}
        if kind not in {k for k, _ in WORKTREE_KINDS}:
            return {"error": "Choose Terminal, Claude Code or Codex."}
        with self._lock:
            if req in self._worktree_jobs:
                return {"started": False, "request": req}
            job = {"request": req, "key": _text(selected), "kind": kind, "state": "creating", "result": None,
                   "launch": None, "source": _text(source), "base": _text(base), "branch": _text(branch),
                   "destination": _text(destination)}
            self._worktree_jobs[req] = job
            for old in [r for r, j in self._worktree_jobs.items() if j["state"] == "done"][:-WORKTREE_JOBS_KEPT]:
                del self._worktree_jobs[old]
        threading.Thread(target=self._worktree_run, args=(job,), daemon=True).start()
        return {"started": True, "request": req}

    def worktree_result(self, request: str) -> dict:
        """Where a request stands: {request, kind, state ("creating", "opening" or "done"), result (worktrees.create's),
        launch ({ok, tty} or {ok: False, error}, once a session was opened or tried)} or {error}."""
        with self._lock:
            job = self._worktree_jobs.get(_text(request))
            if not job:
                return {"error": "This request is no longer known. Close the form and look for the folder."}
            return json_copy({k: job[k] for k in ("request", "kind", "state", "result", "launch")})

    def worktree_open(self, request: str) -> dict:
        """After a worktree was created but its session didn't open: opens a session in that same folder again.
        Never creates another worktree. Returns {started, request} or {error}."""
        with self._lock:
            job = self._worktree_jobs.get(_text(request))
            if not job or not job["result"] or job["result"].get("status") != "created":
                return {"error": "There is no created worktree to open."}
            if job["state"] != "done":
                return {"started": False, "request": job["request"]}
            if job["launch"] and job["launch"].get("ok"):
                return {"error": "Its session is already open."}
            job["state"] = "opening"
        threading.Thread(target=self._worktree_launch, args=(job,), daemon=True).start()
        return {"started": True, "request": job["request"]}

    def _worktree_row(self, key: str) -> dict | None:
        with self._store.lock:
            t = self._store.find_terminal(key)
            if t:
                return {"name": t["label"], "kind": "terminal", "folder": t["cwd"] or ""}
            s = self._store.find_session(key)
            if s:
                return {"name": s.name, "kind": s.agent if s.agent in ("claude", "codex") else "claude",
                        "folder": s.cwd or ""}
        return None

    def _worktree_run(self, job: dict) -> None:
        try:
            result = self._worktree_make(job)
        except Exception as e:              # a bug must not leave the page waiting forever
            result = {"status": "uncertain", "message": f"Something went wrong: {e}. Check the folder before "
                      "trying again.", "path": job["destination"], "retry": False}
        with self._lock:
            job["result"] = result
            if result.get("status") != "created":
                job["state"] = "done"
                return
            job["state"] = "opening"
        self._worktree_launch(job)

    def _worktree_make(self, job: dict) -> dict:
        """Checks the row again, then creates (or, in the demo, pretends to)."""
        stale = {"status": "rejected", "retry": True, "path": job["destination"], "branch": job["branch"],
                 "base": job["base"], "source": job["source"]}
        row = self._worktree_row(job["key"])
        if not row or not row["folder"]:
            return {**stale, "message": "The row this form was opened for is no longer listed. Close the form and "
                                        "open it again from a listed row."}
        now = _demo_worktree_preview(row["folder"]) if self._agent_demo else worktrees.preview(row["folder"])
        if not now["ok"] or now["source"] != job["source"]:
            return {**stale, "message": "That row is no longer in the checkout this form shows. Close the form and "
                                        "open it again."}
        if self._agent_demo:
            return _demo_worktree_create(job)
        return worktrees.create(job["source"], job["base"], job["branch"], job["destination"])

    def _worktree_launch(self, job: dict) -> None:
        """Opens the session in the created folder (the path Git reported, never one from the page)."""
        path = job["result"]["path"]
        if self._agent_demo:
            launch = {"ok": True, "tty": None, "simulated": True}
        else:
            try:
                ok, res = self._gateway.open_window(path, job["kind"], "")
            except Exception as e:
                ok, res = False, str(e)
            launch = {"ok": True, "tty": res} if ok else {"ok": False, "error": res or "Terminal didn't answer."}
            if ok:
                self._store.request_terminal_rescan()
                self._select_tty = (res, time.time())
        with self._lock:
            job["launch"] = launch
            job["state"] = "done"

    # ------------------------------------------------------------------ side-by-side comparison
    def compare_replies(self, left: str | None, right: str | None) -> dict:
        with self._store.lock:
            return {"left": viewmodel.replies(self._store, _text(left)), "right": viewmodel.replies(self._store, _text(right))}

    def compare_changes(self, left: str | None, right: str | None) -> dict:
        """Both rows' git changes; the files of both lists can be opened with change()."""
        out = {}
        found = {}
        with self._lock:
            self._changes_run += 1
            run = self._changes_run
        for side, key in (("left", _text(left)), ("right", _text(right))):
            label, roots, edits = scope_for(self._store, key or None, False)
            files = collect_changes(self._store, roots, edits)
            keys = {id(f): f"{run}{side[0]}:{i}" for i, f in enumerate(files)}
            found.update({keys[id(f)]: f for f in files})
            out[side] = viewmodel.changes(label, files, keys, False)
        with self._lock:
            self._changed, self._diffs = found, {}
        return out

    # ------------------------------------------------------------------ General Agent Chat
    def _agent_settings(self) -> dict:
        with self._lock:
            s = dict(self._settings.get("agent") or desktop_settings.DEFAULT_AGENT)
        if self._agent_demo:
            s.update(enabled=True, provider="fake")
        return s

    def _agent_provider(self):
        s = self._agent_settings()
        if self._agent_demo:
            return FakeProvider()
        own, language = s.get("instructions", ""), s.get("language", "English")
        if s["provider"] == "anthropic":
            key = self._keychain.load() if self._keychain else None
            return AnthropicProvider(key, s["model"], instructions=own, language=language)
        if s["provider"] == "claude-code":
            return ClaudeCodeProvider(model=s["model"], instructions=own, language=language)
        if s["provider"] == "codex":
            return CodexProvider(instructions=own, language=language)
        return FakeProvider()

    def _agent_supervisor(self):
        """Who supervises the agents: the provider chosen to draft, or None when it can't (the built-in
        splitter). The demo's supervisor is scripted."""
        if self._agent_demo:
            return ScriptedSupervisor()
        provider = self._agent_provider()
        return provider if hasattr(provider, "ask") else None

    def agent_view(self) -> dict:
        """The chat and its task cards, and the agents. Reads no key: whether one is saved is asked separately."""
        s = self._agent_settings()
        provider = PROVIDERS.get(s["provider"], FakeProvider)
        out = {"enabled": s["enabled"], "provider": s["provider"], "providerLabel": provider.label,
               "model": s["model"] if s["provider"] in ("anthropic", "claude-code") else "", "demo": self._agent_demo}
        if s["enabled"]:
            out.update(self._agent.view())
            out["agents"] = self._agents.view()
            with self._agent.lock:
                out["described"] = dict(self._agents.described)
            out["supervisor"] = ("Built-in demo supervisor (no AI)" if self._agent_demo
                                 else provider.label if s["provider"] != "fake" else "")
            out["agentTypes"] = self._agent_types.view()
            out["maxInstructions"] = MAX_INSTRUCTIONS
            out["agentTypesSaved"] = bool(self._agent_types.path)
            with self._store.lock:
                out["agentProjects"] = [{"root": p.root, "name": p.name, "label": f"{p.name} — {short_path(p.root)}"}
                                        for p in self._agent._known()]
        return out

    # ---- agents (a supervisor works towards a goal through the sessions, round by round)
    def agents_describe(self, text: str) -> dict:
        """Fills in the Create an agent form from a description, in the background: the page gets an id and
        finds the filled-in fields under it in agent_view()["described"]. Creates nothing."""
        if not self._agent_settings()["enabled"]:
            return {"error": "General Agent Chat is off — turn it on in Settings › Agent."}
        text = _text(text).strip()
        if not text:
            return {"error": "Describe the agent first."}
        if len(text) > MAX_DESCRIPTION:
            return {"error": f"The description is {len(text):,} characters; the limit is {MAX_DESCRIPTION:,}."}
        rid = uuid.uuid4().hex[:12]
        threading.Thread(target=self._agents.describe, args=(text, rid), daemon=True).start()
        return {"started": True, "id": rid}

    def agents_create(self, data) -> dict:
        """Creates an agent from the form and starts it: its supervisor plans the first step. Nothing is
        typed into a session before that step is approved (by you, unless the agent runs on its own)."""
        if not self._agent_settings()["enabled"]:
            return {"error": "General Agent Chat is off — turn it on in Settings › Agent."}
        return self._agents.create(data if isinstance(data, dict) else {})

    def agents_reply(self, agent_id: str, text: str) -> dict:
        """Your answer or guidance for an agent; its supervisor reads it in its next round."""
        return self._agents.reply(_text(agent_id), _text(text))

    def agents_plan(self, agent_id: str) -> dict:
        """The planner's latest plan of an agent, in full (asked for when you open it, not on every refresh)."""
        return self._agents.plan_text(_text(agent_id))

    def agent_type_save(self, data) -> dict:
        """Adds one of your agent types, or changes one (a built-in one is never changed). Agents already
        working keep the type they started with."""
        t, why = self._agent_types.put(data if isinstance(data, dict) else {})
        if not t:
            return {"error": why}
        return {"ok": True, "id": t.id, "warning": why} if why else {"ok": True, "id": t.id}

    def agent_type_delete(self, type_id: str) -> dict:
        """Deletes one of your agent types. Agents already working keep the type they started with."""
        why = self._agent_types.delete(_text(type_id))
        return {"error": why} if why else {"ok": True}

    def agents_pause(self, agent_id: str, paused: bool) -> dict:
        return self._agents.pause(_text(agent_id), paused is True)

    def agents_mode(self, agent_id: str, auto: bool) -> dict:
        """Auto mode on (the agent approves its steps and allows what its runs ask) or off."""
        return self._agents.set_mode(_text(agent_id), ON_ITS_OWN if auto is True else ASK_EACH)

    def agents_stop(self, agent_id: str) -> dict:
        return self._agents.stop(_text(agent_id))

    def agents_remove(self, agent_id: str) -> dict:
        return self._agents.remove(_text(agent_id))

    def agent_tools(self) -> dict:
        """Whether Claude Code and Codex are installed here, and their versions (for Settings › Agent)."""
        if self._agent_demo:
            return {"claude-code": None, "codex": None, "demo": True}
        return {"claude-code": cli_version("claude"), "codex": cli_version("codex"), "demo": False}

    def agent_instructions(self) -> dict:
        """The built-in drafting instructions (shown read-only in Settings › Agent)."""
        s = self._agent_settings()
        return {"builtin": system_prompt("", s.get("language", "English")), "max": desktop_settings.MAX_INSTRUCTIONS,
                "languages": list(desktop_settings.DRAFT_LANGUAGES), "language": s.get("language", "English"),
                "defaultRules": desktop_settings.DEFAULT_RULES, "maxRules": desktop_settings.MAX_RULES}

    def agent_key_status(self) -> dict:
        """Whether an API key is saved (never the key itself)."""
        if self._agent_demo or not self._keychain:
            return {"saved": False, "available": False}
        return {"saved": self._keychain.has_key(), "available": True}

    def agent_save_key(self, key: str) -> dict:
        if self._agent_demo or not self._keychain:
            return {"error": "Keys can't be saved here (demo)."}
        ok, why = self._keychain.save(_text(key))
        return {"saved": ok} if ok else {"error": why}

    def agent_delete_key(self) -> dict:
        if self._agent_demo or not self._keychain:
            return {"saved": False}
        self._keychain.delete()
        return {"saved": self._keychain.has_key()}

    def agent_draft(self, request: str) -> dict:
        """Drafts task cards from a request, in the background (no terminal is touched)."""
        if not self._agent_settings()["enabled"]:
            return {"error": "General Agent Chat is off — turn it on in Settings › Agent."}
        request = _text(request).strip()
        if not request:
            return {"error": "Write a request first."}
        if self._agent.drafting:
            return {"error": "Still drafting the previous request."}
        rid = uuid.uuid4().hex[:12]

        def run():
            try:
                result = self._agent.draft(request, rid)
            except Exception as e:                     # draft() records its own failures: this is a last resort
                result = {"error": f"Drafting failed unexpectedly ({type(e).__name__}). Your request is still in "
                                   "the field: try again."}
            if result.get("error"):
                self._notice_text(result["error"], title="Agent", severity="warning", timeout=8)
            else:
                n = result["cards"]
                self._notice_text(f"{n} task card{'s' if n != 1 else ''} drafted — review them before sending."
                                  + (f" {len(result['questions'])} question(s) need you." if result["questions"] else ""),
                                  title="Agent", timeout=5)
        threading.Thread(target=run, daemon=True).start()
        return {"started": True, "id": rid}

    def agent_edit(self, card_id: str, fields) -> dict:
        return self._agent.edit(_text(card_id), fields if isinstance(fields, dict) else {})

    def agent_project(self, card_id: str, root: str) -> dict:
        return self._agent.choose_project(_text(card_id), _text(root))

    def agent_target(self, card_id: str, sid: str) -> dict:
        return self._agent.choose_target(_text(card_id), _text(sid))

    def agent_remove(self, card_id: str) -> dict:
        return self._agent.remove(_text(card_id))

    def agent_remove_chain(self, chain: str) -> dict:
        """Takes a whole chain off the list (what was sent stays in its sessions)."""
        return self._agent.remove_chain(_text(chain))

    def agent_approve(self, card_id: str, prompt: str, sid: str, retry: bool = False) -> dict:
        """Approves one card for the prompt and session the page showed, then sends it in the background.
        Refused when the card changed since (an edit that hadn't reached the page yet)."""
        ok, why, card = self._agent.approve(_text(card_id), retry=retry is True, shown=(_text(prompt), _text(sid)))
        if not ok:
            return {"error": why}
        self._agent_send([card])
        return {"ok": True}

    def agent_approve_ready(self, shown) -> dict:
        """Approves the ready cards the page showed ([[card id, prompt, session id], …]), unchanged ones
        only, and sends them one after another."""
        rows = shown if isinstance(shown, list) else []
        cards = self._agent.approve_ready({_text(r[0]): (_text(r[1]), _text(r[2])) for r in rows
                                           if isinstance(r, list) and len(r) == 3})
        if cards:
            self._agent_send(cards)
            return {"approved": len(cards)}
        paused = self._agent.paused()
        return {"approved": 0, "error": paused["reason"]} if paused else {"approved": 0}

    def agent_approve_chain(self, chain: str, mode: str, revision: str) -> dict:
        """Approves a chain as the page showed it (its revision: every step's text and session). mode "steps":
        each step's prompt is approved on its own later; "auto": every step goes as soon as the one before it
        has answered."""
        ok, why, cards = self._agent.approve_chain(_text(chain), _text(mode), _text(revision))
        if not ok:
            return {"error": why}
        if cards:
            self._agent_send(cards)
        return {"ok": True, "sending": len(cards)}

    def agent_run_answer(self, card_id: str, approval_id: str, allow: bool) -> dict:
        """Allows or denies what a card's background run asked to do."""
        return self._agent.answer_run(_text(card_id), _text(approval_id), allow is True)

    def agent_run_stop(self, card_id: str) -> dict:
        return self._agent.stop_run(_text(card_id))

    def _shutdown(self) -> None:
        """terminALL is closing (called by the window, never the page): background runs end with it, as
        nobody would see what they ask. A recording stops and the microphone is released."""
        self._voice.close()
        self._agent.stop_all()

    def _run_sessions(self) -> set[str]:
        """Sessions that are background runs: their questions and ends are told on their cards, not again."""
        return self._agent.run_sessions()

    def _tell_runs(self):
        """What background runs did since the last refresh that the user must hear about."""
        for kind, card in self._agent.take_notices():
            if kind == "approval":
                ask = card.run_approvals[-1]["title"] if card.run_approvals else "do something"
                title, message, severity = "terminALL · Waiting for your answer", f"[{card.project}] asks to {ask}", "warning"
            elif card.state == agent_drafts.DELIVERED:
                title, message, severity = "terminALL · Finished", f"[{card.project}] {card.note}", "information"
            else:
                title, message, severity = "terminALL · Background run stopped", f"[{card.project}] {card.note}", "warning"
            self._notice_text(message, title="Agent", severity=severity, timeout=8)
            if config.NOTIFY:
                threading.Thread(target=self._gateway.notify, args=(title, message, config.NOTIFY_SOUND),
                                 daemon=True).start()

    def _tell_inbox_problems(self):
        problems = self._agent.inbox.problems
        for p in problems[self._inbox_told:]:
            self._notice_text(p, title="Agent", severity="warning", timeout=12)
        self._inbox_told = len(problems)

    def agent_tick(self) -> None:
        """After each refresh: attaches finished steps' answers to the steps after them. An automatic chain's
        next step is sent; otherwise the user is told it is ready to approve. A chain whose last turn is
        over is marked completed."""
        self._tell_inbox_problems()
        self._tell_runs()
        if not self._agent_settings()["enabled"]:
            return
        for card in self._agent.reconcile():
            self._notice_text(f"[{card.project}] delivered: {card.note}", title="Agent", severity="information", timeout=6)
        for card, auto in self._agent.advance():
            if auto:
                self._agent_send([card])
                continue
            message = f"Step {card.step} for {card.project} has the answer of step {card.step - 1}: review and approve it."
            self._notice_text(message, title="Agent", severity="information", timeout=10)
            if config.NOTIFY:
                threading.Thread(target=self._gateway.notify, args=("terminALL · Next step ready", message,
                                                                     config.NOTIFY_SOUND), daemon=True).start()
        self._agent.complete()
        think, send = self._agents.tick()
        for mid, token in think:
            threading.Thread(target=self._agent_think, args=(mid, token), daemon=True).start()
        if send:
            self._agent_send(send)
        self._tell_agents()

    def _agent_think(self, mid: str, token: int) -> None:
        try:
            self._agents.think(mid, token)
        except Exception as e:                  # think() records its own failures: this is a last resort
            self._notice_text(f"An agent's supervisor stopped unexpectedly ({type(e).__name__}).", title="Agent",
                              severity="warning", timeout=8)
        self._tell_agents()

    def _tell_agents(self) -> None:
        """An agent that now needs you, or that ended, is told in the window and with a notification."""
        for state, m in self._agents.take_notices():
            severity = "information" if state in (missions.DONE, missions.APPROVAL) else "warning"
            title = {missions.DONE: "Agent finished", missions.FAILED: "Agent failed",
                     missions.APPROVAL: "Agent step ready"}.get(state, "Agent needs you")
            message = f"[{m.name}] {m.note}"
            self._notice_text(message, title="Agent", severity=severity, timeout=8)
            if config.NOTIFY:
                threading.Thread(target=self._gateway.notify, args=("terminALL · " + title, message, config.NOTIFY_SOUND),
                                 daemon=True).start()

    def _agent_send(self, cards: list) -> None:
        def run():
            for card in cards:
                state = self._agent.send(card)
                if state in (agent_drafts.RUNNING, agent_drafts.ASKING):
                    continue                    # a background run: its progress is on the card, its end is told
                severity = "information" if state == agent_drafts.DELIVERED else "warning"
                self._notice_text(f"[{card.project}] {state}: {card.note}", title="Agent", severity=severity, timeout=6)
                if state != agent_drafts.DELIVERED and card.chain and config.NOTIFY:
                    # a chain may be running while the user is elsewhere: a stopped step must reach them
                    self._gateway.notify(f"terminALL · Step {card.step} {state}", f"[{card.project}] {card.note}",
                                         config.NOTIFY_SOUND)
        threading.Thread(target=run, daemon=True).start()

    def play_sound(self, name: str) -> bool:
        """Plays one of the system's notification sounds (only those, by name) so it can be chosen by ear."""
        if _text(name) not in desktop_settings.sounds():
            return False
        subprocess.Popen(["/usr/bin/afplay", os.path.join(desktop_settings.SOUNDS_DIR, name + ".aiff")],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True

    def test_notification(self) -> dict:
        """Sends a notification as a session would, with the chosen sound."""
        ok, reason = self._gateway.notify("terminALL · Test notification",
                                          "This is how terminALL tells you a session needs you.",
                                          config.NOTIFY_SOUND)
        return {"sent": bool(ok), "reason": _text(reason)}

    # ------------------------------------------------------------------ acting
    def send(self, selected: str | None, text: str) -> dict:
        """Enter in the message field. Returns whether the page should clear the field."""
        selected, text = _text(selected), clean_command(_text(text))
        if self._agent.busy_with(selected):
            self._notice(Outcome("An approved task card is being sent to this session — wait for it to finish.",
                                 severity="warning"))
            return {"clear": False}
        with self._store.lock:
            if is_terminal_key(selected):
                step = self._terminal.submit(selected, self._store.find_terminal(selected), text)
            else:
                step = self._claude.submit(self._store.find_session(selected), text)
        self._perform(step)
        return {"clear": step.clear_input}

    def reply(self, key: str | None, text: str) -> dict:
        """The Replies view's composer: the same two steps as the message field (text is typed into the
        session's input box, then an empty send submits it), always to the session whose replies are open
        (`key`, fixed when the view opened), never to the dashboard's selected row. Notices it causes carry
        the key as their origin, so text that couldn't be sent goes back to this view's draft."""
        key, text = _text(key), clean_command(_text(text))
        if self._agent.busy_with(key):
            self._notice(Outcome("An approved task card is being sent to this session — wait for it to finish.",
                                 severity="warning"), key)
            return {"clear": False}
        with self._store.lock:
            session = None if is_terminal_key(key) else self._store.find_session(key)
            other = self._claude.pending if self._claude.pending and self._claude.pending.key != key else None
            if not session:
                step = Step(Outcome("This session is no longer listed — nothing was sent.", severity="warning"))
            elif key in self._replying:
                step = Step(Outcome(f"Still typing the last message into {session.name} — wait a moment.",
                                    severity="warning"))
            elif other:
                # typing here would replace that text, and an empty send can't submit it from here
                step = Step(Outcome(f"Text is waiting in {other.name}'s input box. Submit or cancel it from the "
                                    "dashboard first — nothing was sent.", severity="warning", timeout=6))
            else:
                step = self._claude.submit(session, text)
        self._perform(step, key)
        return {"clear": step.clear_input}

    def command(self, selected: str | None, text: str) -> None:
        """Enter in the command field; an empty field confirms a pending /close."""
        raw = _text(text).strip()
        sel = self._selection(_text(selected))
        if raw and raw != "/":
            self._perform(self._commands.run(raw, sel))
        elif self._commands.is_close_pending():
            self._perform(self._commands.confirm(sel))

    def cancel(self) -> None:
        """Esc: drop anything waiting for a second Enter."""
        for o in (self._terminal.cancel(), self._claude.cancel(), self._commands.cancel()):
            if o:
                self._notice(o)

    # ------------------------------------------------------------------ internals
    def _perform(self, step: Step, origin: str = "") -> None:
        """Shows a step's notice and runs its work on a thread. origin: the session a Replies view sent to;
        its key is on the notices, and the session counts as being typed into until the work is done."""
        if step.notice and step.notice.restart:
            if self._on_restart:
                self._on_restart()
            else:
                self._notice(Outcome("Restart isn't available here", severity="warning"))
            return
        if step.notice and step.notice.message:
            self._notice(step.notice, origin)
        if step.work:
            if origin:
                self._replying.add(origin)

            def run():
                try:
                    outcome = step.work()
                finally:
                    self._replying.discard(origin)
                if outcome.select_tty:
                    self._select_tty = (outcome.select_tty, time.time())
                self._notice(outcome, origin)
            threading.Thread(target=run, daemon=True).start()

    def _notice_text(self, message: str, title: str = "", severity: str = "information", timeout: float = 4) -> None:
        self._notice(Outcome(message, severity=severity, timeout=timeout, title=title))

    def _notice(self, o: Outcome, origin: str = "") -> None:
        """origin: the session whose Replies view caused it (its text goes back there, not to the message field)."""
        if not (o.message or o.restore_text):
            return
        with self._lock:
            self._notices.append({"message": o.message, "title": o.title or "", "severity": o.severity,
                                  "timeout": o.timeout, "restore": o.restore_text or "", "origin": origin})

    def _new_window_row(self, rows: list[dict]) -> str | None:
        """The row of a window opened with /create, once it is listed."""
        if not self._select_tty:
            return None
        tty, since = self._select_tty
        keys = {r["key"] for r in rows}
        key = terminal_key(tty) if terminal_key(tty) in keys else next(
            (s.sid for s in self._store.all_sessions() if s.live and s.tty == tty and s.sid in keys), None)
        if key or time.time() - since > NEW_WINDOW_WAIT:
            self._select_tty = None
        return key

    def _selection(self, selected: str | None) -> Selection:
        with self._store.lock:
            t = self._store.find_terminal(selected)
            if t:
                return Selection(key=selected, name=f"⌨ {t['label']}", tty=t["tty"], folder=t["cwd"] or HOME)
            s = self._store.find_session(selected)
            if not s:
                return Selection(key=selected)
            return Selection(key=selected, name=s.name, tty=s.tty if s.live and s.tty != "-" else None,
                             folder=s.cwd if s.cwd and os.path.isdir(s.cwd) else HOME, is_claude=True,
                             agent=s.agent)

    def _pending_keys(self) -> set[str]:
        """Rows with a send waiting for its second Enter."""
        return {p.key for p in (self._claude.pending, self._terminal.pending) if p}

    def _field_titles(self, selected: str | None) -> dict:
        out = self._row_field_titles(selected)
        other = next((p for p in (self._claude.pending, self._terminal.pending) if p and p.key != selected), None)
        if other and not out["messagePending"]:
            out["message"] += f"  ·  ↵ text is waiting for {other.name} — select it to submit"
            out["elsewhere"] = f"Text is waiting for {other.name} — select that row to submit it."
        return out

    def _reply_composer(self, key: str) -> dict:
        """What the Replies view's composer can do for this session: where it sends, its button, whether
        the button works and why not. Store lock held."""
        out = self._row_field_titles(key)
        s = self._store.find_session(key)
        other = self._claude.pending if self._claude.pending and self._claude.pending.key != key else None
        note, actionable = out["note"], out["actionable"]
        if not s.live:
            note, actionable = "This session is closed: its replies stay readable, but nothing can be sent to it.", False
        elif s.tty == "-":
            note, actionable = ("This session has no terminal window (it runs in the background), so terminALL "
                                "can't type into it."), False
        elif other:
            note, actionable = (f"Text is waiting in {other.name}'s input box — submit or cancel it from the "
                                "dashboard first."), False
        elif key in self._replying:
            note, actionable = f"Typing into {s.name}…", False
        return {"target": out["target"], "action": out["action"], "actionable": actionable, "note": note,
                "pending": out["messagePending"], "sending": key in self._replying}

    def _row_field_titles(self, selected: str | None) -> dict:
        """What the next Enter in each field will do, said in full (message, command) and in parts for the
        composer: where a message goes (target), what its button does (action, actionable) and what waits
        (note). Call with the store lock held."""
        p = self._commands.pending_close
        out = {"command": f"■ Close {p.name}? Enter on an empty field: confirm · Esc: cancel" if p else COMMAND_HINT,
               "commandPending": bool(p), "messagePending": False,
               # the close is confirmed only on its own row: elsewhere the button runs commands as usual
               "commandAction": "Confirm close" if p and p.key == selected else "Run",
               "commandNote": ("" if not p else f"Close {p.name}? Confirm, or Esc to cancel." if p.key == selected
                               else f"A /close waits for {p.name} — select that row to confirm it, or Esc to cancel."),
               "target": None, "action": "Send", "actionable": False, "note": "", "elsewhere": ""}
        t = self._store.find_terminal(selected)
        if t:
            out["target"] = {"kind": "terminal", "name": t["label"], "provider": "Terminal", "tty": t["tty"],
                             "project": self._store.project_of(t["cwd"]), "live": True}
            out["actionable"] = True
            if self._terminal.is_pending_for(selected):
                out["messagePending"] = True
                out["message"] = (f"⌘ “{one_line(self._terminal.pending.text, 40)}” → ⌨ {t['label']}: press Enter on "
                                  "an empty field to RUN · typing new text replaces it · Esc: cancel")
                out["action"] = "Run"
                out["note"] = f"“{one_line(self._terminal.pending.text, 40)}” is ready to run in {t['label']}."
            else:
                extra = f" · {one_line(t['cmd'], 24)} is running: the text goes to it" if not t["idle"] else ""
                out["message"] = f"Message → ⌨ {t['label']} ({t['tty']}) · Enter: confirm · 2nd Enter: run{extra}"
                out["action"] = "Confirm"
            return out
        s = self._store.find_session(selected)
        if s:
            out["target"] = {"kind": "session", "name": s.name, "provider": AGENT_LABEL.get(s.agent, s.agent),
                             "tty": s.tty if s.live and s.tty != "-" else "", "project": self._store.project_of(s.cwd),
                             "live": bool(s.live)}
        if not s:
            out["message"] = "Message (select a session)"
        elif not s.live:
            out["message"] = f"Message → {s.name} (closed — can't send)"
            out["action"] = "Closed"
        elif self._claude.is_pending_for(s.sid):
            out["messagePending"] = True
            out["message"] = (f"↵ Text is waiting in {s.name}'s input box — press Enter on an empty field to SUBMIT"
                              " · type to append · Esc: cancel")
            out["action"], out["actionable"] = "Submit", True
            out["note"] = f"Text is waiting in {s.name}'s input box: Submit sends it."
        else:
            out["message"] = f"Message → {s.name} ({s.tty}) · Enter: type into session · 2nd Enter: submit"
            out["action"], out["actionable"] = "Type into session", True
        return out


PROVIDERS = {"fake": FakeProvider, "claude-code": ClaudeCodeProvider, "codex": CodexProvider,
             "anthropic": AnthropicProvider}


def _demo_worktree_preview(folder: str) -> dict:
    """The demo's preview: made from the row's made-up folder, with no Git at all."""
    source = os.path.normpath(folder)
    base = hashlib.sha1(source.encode()).hexdigest()
    return {"ok": True, "source": source, "repo": os.path.basename(source), "base": base, "short": base[:7],
            "subject": "Demo commit (nothing is read from Git)", "branch": "main", "detached": False,
            "suggestedBranch": "worktree-1", "suggestedDestination": worktrees.suggest_destination(source, "worktree-1")}


def _demo_worktree_create(job: dict) -> dict:
    """The demo's result: checks the fields the way a real request would, creates nothing."""
    out = {"source": job["source"], "base": job["base"], "branch": job["branch"], "path": job["destination"]}
    errors = {}
    if not job["branch"] or " " in job["branch"]:
        errors["branch"] = "Enter a branch name with no spaces."
    if not os.path.isabs(os.path.expanduser(job["destination"])):
        errors["destination"] = "Enter the full path of the new folder."
    if errors:
        return {**out, "status": "rejected", "retry": True, "errors": errors, "message": next(iter(errors.values()))}
    return {**out, "status": "created", "retry": False, "simulated": True,
            "message": "Demo: nothing was created and no window was opened."}


def json_copy(value):
    return json.loads(json.dumps(value))


def _text(value) -> str:
    """Values from the page are untrusted: anything that isn't a string becomes empty."""
    return value if isinstance(value, str) else ""
