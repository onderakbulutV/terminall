"""Bottom bar: the message field (sends to the selected row) and the command field (/create, /close…).

The command field completes with Tab. One candidate fills the field; several open a list above it,
where ↑/↓ (or Tab) move, Enter picks and Esc closes."""
from __future__ import annotations

import os

from textual import events
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.suggester import SuggestFromList
from textual.widgets import Input, OptionList, Static
from textual.widgets.option_list import Option

from ..commands import COMMANDS, CommandRunner, Selection
from ..completion import common_prefix, complete, display_name
from ..config import HOME
from ..formatting import one_line
from ..messaging import ClaudeMessenger, Outcome, TerminalMessenger, clean_command
from ..store import Store, is_terminal_key

COMMAND_TITLE = "Command  (/)  ·  Tab: complete"


class PasteInput(Input):
    """A one-line field that keeps all of a multi-line paste, its lines joined with spaces. Textual's
    Input keeps only the first line; sending turns line breaks into spaces anyway (clean_command)."""

    def on_paste(self, event: events.Paste):
        event.prevent_default()          # skip Input's own handler, which drops every line after the first
        event.stop()
        text = " ".join(line.strip() for line in event.text.splitlines() if line.strip())
        if not text:
            return
        if self.selection.is_empty:
            self.insert_text_at_cursor(text)
        else:
            self.replace(text, *self.selection)


class CommandInput(PasteInput):
    """The command field: Tab completes, and ↑/↓ drive the suggestion list while it is open."""
    BINDINGS = [
        Binding("tab", "complete", "Complete", show=False),
        Binding("down", "menu_move(1)", show=False),
        Binding("up", "menu_move(-1)", show=False),
    ]

    def action_complete(self):
        self.app.query_one(CommandBar).complete()

    def action_menu_move(self, step: int):
        self.app.query_one(CommandBar).move_highlight(step)


class CommandBar(Vertical):
    DEFAULT_CSS = """
    CommandBar { height: auto; }
    CommandBar #menurow { height: auto; display: none; }
    CommandBar #menurow.open { display: block; }
    CommandBar #menuspace { width: 3fr; height: 1; }
    CommandBar #menu { width: 2fr; height: auto; max-height: 10; background: #161b22;
                       border: round #56d4dd; border-title-color: #56d4dd; }
    CommandBar #menu > .option-list--option-highlighted { background: #1f6feb 60%; }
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
        self._candidates: list[str] = []

    def compose(self):
        with Horizontal(id="menurow"):
            yield Static(id="menuspace")
            yield OptionList(id="menu")
        with Horizontal(id="inputs"):
            yield PasteInput(id="cmd", placeholder="Message/command for the selected row — Enter, then Enter on an empty field")
            yield CommandInput(id="gcmd", placeholder="/create terminal-session · /close · /help",
                               suggester=SuggestFromList(COMMANDS, case_sensitive=False), select_on_focus=False)

    def on_mount(self):
        self.query_one("#gcmd", Input).border_title = COMMAND_TITLE
        menu = self.query_one("#menu", OptionList)
        menu.can_focus = False      # focus stays in the command field; keys are forwarded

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

    # ---- completion
    @property
    def menu_open(self) -> bool:
        return self.query_one("#menurow").has_class("open")

    def complete(self):
        """Tab: fill the only candidate, or extend to the common prefix and list the candidates."""
        if self.menu_open:
            self.move_highlight(1)
            return
        field = self.query_one("#gcmd", Input)
        candidates = complete(field.value, self.selection().folder)
        if not candidates:
            self.app.bell()
            return
        if len(candidates) == 1:
            self._fill(candidates[0])
            return
        prefix = common_prefix(candidates)
        if len(prefix) > len(field.value):
            self._fill(prefix)
        self._open_menu(candidates)

    def move_highlight(self, step: int):
        if not self.menu_open:
            return
        menu = self.query_one("#menu", OptionList)
        count = len(self._candidates)
        current = menu.highlighted if menu.highlighted is not None else -step
        menu.highlighted = (current + step) % count

    def close_menu(self) -> bool:
        """Closes the suggestion list; returns whether it was open."""
        if not self.menu_open:
            return False
        self.query_one("#menurow").remove_class("open")
        self._candidates = []
        return True

    def _open_menu(self, candidates: list[str]):
        self._candidates = candidates
        menu = self.query_one("#menu", OptionList)
        menu.clear_options()
        menu.add_options([Option(display_name(c)) for c in candidates])
        menu.highlighted = 0
        menu.border_title = f"{len(candidates)} matches · ↑/↓ · Enter: pick · Esc: close"
        self.query_one("#menurow").add_class("open")

    def _pick_highlighted(self):
        menu = self.query_one("#menu", OptionList)
        if menu.highlighted is not None and self._candidates:
            choice = self._candidates[menu.highlighted]
            self.close_menu()
            self._fill(choice)

    def on_option_list_option_selected(self, event: OptionList.OptionSelected):   # mouse click
        event.stop()
        self.query_one("#menu", OptionList).highlighted = event.option_index
        self._pick_highlighted()
        self.query_one("#gcmd", Input).focus()

    def _fill(self, text: str):
        field = self.query_one("#gcmd", Input)
        field.value = text
        field.cursor_position = len(text)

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
        if self.menu_open:              # Enter picks from the list instead of running
            self._pick_highlighted()
            return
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
                             folder=s.cwd if s.cwd and os.path.isdir(s.cwd) else HOME, is_claude=True,
                             agent=s.agent)
