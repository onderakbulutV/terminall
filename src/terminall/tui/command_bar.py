"""Bottom bar: the message field (sends to the selected row) and the command field (/create, /focus…)."""
from __future__ import annotations

import os

from textual.containers import Horizontal
from textual.suggester import SuggestFromList
from textual.widgets import Input

from ..commands import COMMANDS, CommandRunner
from ..config import HOME
from ..formatting import one_line
from ..messaging import ClaudeMessenger, Outcome, TerminalMessenger, clean_command
from ..store import Store, is_terminal_key


class CommandBar(Horizontal):
    DEFAULT_CSS = """
    CommandBar { height: 3; }
    CommandBar #cmd { width: 3fr; height: 3; background: #0d1117; border: round #30363d; border-title-color: #d2a8ff; }
    CommandBar #gcmd { width: 2fr; height: 3; background: #0d1117; border: round #30363d; border-title-color: #56d4dd; }
    CommandBar #cmd:focus { border: round #d2a8ff; }
    CommandBar #gcmd:focus { border: round #56d4dd; }
    """

    def __init__(self, store: Store, claude: ClaudeMessenger, terminal: TerminalMessenger,
                 commands: CommandRunner, **kw):
        super().__init__(**kw)
        self.store, self.claude, self.terminal, self.commands = store, claude, terminal, commands

    def compose(self):
        yield Input(id="cmd", placeholder="Message/command for the selected row — Enter, then Enter on an empty field")
        yield Input(id="gcmd", placeholder="/create terminal-session · /help",
                    suggester=SuggestFromList(COMMANDS, case_sensitive=False), select_on_focus=False)

    def on_mount(self):
        self.query_one("#gcmd", Input).border_title = "Command  (/)"

    # ---- focus
    def focus_message(self):
        self.query_one("#cmd", Input).focus()

    def focus_command(self):
        field = self.query_one("#gcmd", Input)
        field.focus()
        if not field.value:
            field.value = "/"
            field.cursor_position = 1

    def cancel_pending(self) -> list[Outcome]:
        """Esc: drop any message or command waiting for its second Enter."""
        return [o for o in (self.terminal.cancel(), self.claude.cancel()) if o]

    def restore(self, text: str):
        field = self.query_one("#cmd", Input)
        if not field.value:
            field.value = text

    # ---- title
    def update_title(self, selected: str | None):
        """Shows the target and what the next Enter will do. Call with the store lock held."""
        field = self.query_one("#cmd", Input)
        t = self.store.find_terminal(selected)
        if t:
            pending = self.terminal.pending
            if self.terminal.is_pending_for(selected):
                field.border_title = (f"⌘ “{one_line(pending.text, 40)}” → ⌨ {t['label']}: press Enter on an empty "
                                      "field to RUN  ·  typing new text replaces it  ·  Esc: cancel")
            else:
                extra = f"  ·  {one_line(t['cmd'], 24)} is running: the text goes to it" if not t["idle"] else ""
                field.border_title = f"Message  → ⌨ {t['label']}  ({t['tty']})   Enter: confirm · 2nd Enter: run{extra}"
            return
        s = self.store.find_session(selected)
        if not s:
            field.border_title = "Message  (select a session)"
        elif not s.live:
            field.border_title = f"Message  → {s.name}  (closed — can't send)"
        elif self.claude.is_pending_for(s.sid):
            field.border_title = (f"↵ Text is waiting in {s.name}'s input box — press Enter on an empty field to SUBMIT"
                                  "  ·  type to append  ·  Esc: cancel")
        else:
            field.border_title = f"Message  → {s.name}  ({s.tty})   Enter: type into session · 2nd Enter: submit · Esc: back"

    # ---- submit
    def on_input_submitted(self, event: Input.Submitted):
        event.stop()
        selected = self.app.selected
        if event.input.id == "gcmd":
            raw = event.value.strip()
            event.input.value = ""
            if raw and raw != "/":
                default_dir, tty = self._selection_context(selected)
                self.app.perform(self.commands.run(raw, default_dir, tty))
            return
        text = clean_command(event.value)
        with self.store.lock:
            if is_terminal_key(selected):
                step = self.terminal.submit(selected, self.store.find_terminal(selected), text)
            else:
                step = self.claude.submit(self.store.find_session(selected), text)
        if step.clear_input:
            event.input.value = ""
        self.app.perform(step)

    def _selection_context(self, selected: str | None) -> tuple[str, str | None]:
        """(folder for new windows, tty of the selected row's window)."""
        with self.store.lock:
            t = self.store.find_terminal(selected)
            if t:
                return t["cwd"] or HOME, t["tty"]
            s = self.store.find_session(selected)
            folder = s.cwd if s and s.cwd and os.path.isdir(s.cwd) else HOME
            tty = s.tty if s and s.live and s.tty != "-" else None
            return folder, tty
