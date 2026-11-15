"""Bottom bar: the message field (sends to the selected row) and the command field (/create, /close…)."""
from __future__ import annotations

import os

from textual.containers import Horizontal, Vertical
from textual.suggester import SuggestFromList
from textual.widgets import Input

from ..commands import COMMANDS, CommandRunner, Selection
from ..config import HOME
from ..formatting import one_line
from ..messaging import ClaudeMessenger, Outcome, TerminalMessenger, clean_command
from ..store import Store, is_terminal_key

COMMAND_TITLE = "Command  (/)"


class CommandBar(Vertical):
    DEFAULT_CSS = """
    CommandBar { height: auto; }
    CommandBar #inputs { height: 3; }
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
        with Horizontal(id="inputs"):
            yield Input(id="cmd", placeholder="Message/command for the selected row — Enter, then Enter on an empty field")
            yield Input(id="gcmd", placeholder="/create terminal-session · /close · /help",
                               suggester=SuggestFromList(COMMANDS, case_sensitive=False), select_on_focus=False)

    def on_mount(self):
        self.query_one("#gcmd", Input).border_title = COMMAND_TITLE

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
        """Esc: drop anything waiting for a second Enter (message, terminal command, /close)."""
        return [o for o in (self.terminal.cancel(), self.claude.cancel(), self.commands.cancel()) if o]

    def restore(self, text: str):
        field = self.query_one("#cmd", Input)
        if not field.value:
            field.value = text

    # ---- titles
    def update_title(self, selected: str | None):
        """Shows the target and what the next Enter will do. Call with the store lock held."""
        command = self.query_one("#gcmd", Input)
        p = self.commands.pending_close
        command.border_title = (f"■ Close {p.name}? Enter on an empty field: confirm · Esc: cancel" if p
                                else COMMAND_TITLE)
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
        if event.input.id == "gcmd":
            self._submit_command(event)
            return
        selected = self.app.selected
        text = clean_command(event.value)
        with self.store.lock:
            if is_terminal_key(selected):
                step = self.terminal.submit(selected, self.store.find_terminal(selected), text)
            else:
                step = self.claude.submit(self.store.find_session(selected), text)
        if step.clear_input:
            event.input.value = ""
        self.app.perform(step)

    def _submit_command(self, event: Input.Submitted):
        raw = event.value.strip()
        event.input.value = ""
        if raw and raw != "/":
            self.app.perform(self.commands.run(raw, self.selection()))
        elif self.commands.is_close_pending():
            self.app.perform(self.commands.confirm(self.selection()))

    def selection(self) -> Selection:
        """The selected row as a command target."""
        selected = self.app.selected
        with self.store.lock:
            t = self.store.find_terminal(selected)
            if t:
                return Selection(key=selected, name=f"⌨ {t['label']}", tty=t["tty"], folder=t["cwd"] or HOME)
            s = self.store.find_session(selected)
            if not s:
                return Selection(key=selected)
            return Selection(key=selected, name=s.name, tty=s.tty if s.live and s.tty != "-" else None,
                             folder=s.cwd if s.cwd and os.path.isdir(s.cwd) else HOME, is_claude=True)
