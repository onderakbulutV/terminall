"""Answer view: the question a Claude or Codex session shows on screen, with its choices. Picking a choice
takes two Enters, like sending a message: the first one arms it, the second one answers. A Codex choice that
terminALL can't pick is shown greyed out with the reason, and can't be armed."""
from __future__ import annotations

from rich.text import Text
from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import Vertical, VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Footer, Input, OptionList, Static
from textual.widgets.option_list import Option

from ...claude.questions import Question
from ...claude.session import AGENT_LABEL

HELP = "↑/↓ or 1–9: choose · Enter: pick · Enter again: answer · Esc: close"


def question_text(q: Question) -> Text:
    t = Text()
    for i, line in enumerate(q.context):
        last = i == len(q.context) - 1
        t.append(line + "\n", style="bold #e3b341" if i == 0 or last else "#c9d1d9")
    return t


def choice_text(row) -> Text:
    if row.unavailable:
        t = Text(row.title, style="#6e7681")
        t.append(f"  in its window (/focus): {row.unavailable}", style="italic #6e7681")
        return t
    t = Text(row.title, style="bold #c9d1d9")
    if row.detail:
        t.append("  " + " ".join(row.detail), style="#8b949e")
    if row.takes_text:
        t.append("  ✎ with your text", style="#d2a8ff")
    return t


class AnswerScreen(ModalScreen):
    BINDINGS = [Binding("escape", "back", "Close"), Binding("ctrl+c", "app.quit", "Quit", priority=True)] + [
        Binding(str(n), f"choose({n})", show=False) for n in range(1, 10)]
    CSS = """
    AnswerScreen { align: center middle; background: #010409 70%; }
    #abox { width: 88%; height: auto; max-height: 90%; border: round #ffa657; background: #0d1117;
            border-title-color: #ffa657; border-subtitle-color: #8b949e; }
    #aq { height: auto; max-height: 26; padding: 0 1 1 1; }
    #achoices { height: auto; max-height: 12; border: none; background: #0d1117; }
    #atext { display: none; margin: 0 1; }
    #atext.shown { display: block; }
    """

    def __init__(self, sid: str):
        super().__init__()
        self.sid = sid
        self.question: Question | None = None
        self.armed: tuple | None = None     # (fingerprint, row, text) waiting for the second Enter
        self.sent = False                   # an answer went out: close quietly once the question is gone
        self.sending: str | None = None     # fingerprint of the question an answer is on its way to

    def compose(self) -> ComposeResult:
        with Vertical(id="abox"):
            with VerticalScroll(id="aq"):
                yield Static()
            yield OptionList(id="achoices")
            yield Input(id="atext", placeholder="Your answer — Enter, then Enter again to send")
        yield Footer()

    def on_mount(self):
        self.reload()
        self.query_one(OptionList).focus()

    # ---- data
    def reload(self) -> None:
        """Called on every app refresh: redraws only when the question changed."""
        store = self.app.store
        with store.lock:
            s = store.find_session(self.sid)
            q = store.find_question(self.sid)
            name = s.name if s else "?"
        if q is None:
            if not self.sent:
                self.app.notify(f"{name} is no longer showing a question", timeout=4)
            self.dismiss()
            return
        if self.question and q.fingerprint == self.question.fingerprint:
            return
        self.question, self.armed, self.sending = q, None, None   # a new question: confirm again
        self.query_one("#aq Static", Static).update(question_text(q))
        choices = self.query_one(OptionList)
        choices.clear_options()
        choices.add_options([Option(choice_text(r)) for r in q.rows])
        choices.highlighted = q.cursor
        box = self.query_one("#abox")
        box.border_title = f"{AGENT_LABEL.get(q.agent, q.agent)} is asking · {name}"
        box.border_subtitle = HELP
        self._show_text_field()

    # ---- choosing
    def action_choose(self, n: int):
        if self.question and n <= len(self.question.rows):
            self.query_one(OptionList).highlighted = n - 1
            self.query_one(OptionList).focus()

    def on_option_list_option_highlighted(self, event: OptionList.OptionHighlighted):
        if self.armed and self.armed[1] != event.option_index:
            self.armed = None
            self.query_one("#abox").border_subtitle = HELP
        self._show_text_field()

    def on_option_list_option_selected(self, event: OptionList.OptionSelected):
        row = self.question.rows[event.option_index]
        if row.unavailable:
            self.armed = None
            self.query_one("#abox").border_subtitle = f"Can't be picked here: {row.unavailable} — /focus opens its window"
            return
        if row.takes_text:
            self.query_one(Input).focus()
            return
        self._pick(event.option_index, "")

    def on_input_submitted(self, event: Input.Submitted):
        event.stop()
        index = self.query_one(OptionList).highlighted
        if not event.value.strip():
            self.app.notify("Type your answer first", severity="warning", timeout=3)
            return
        self._pick(index, event.value)

    def _pick(self, index: int, text: str):
        q = self.question
        if q.rows[index].unavailable:
            return
        if self.sending == q.fingerprint:
            self.query_one("#abox").border_subtitle = "answering… (already sent)"
            return
        if self.armed == (q.fingerprint, index, text):
            self.armed = None
            self.sent = True
            self.sending = q.fingerprint
            with self.app.store.lock:
                session = self.app.store.find_session(self.sid)
            self.query_one("#abox").border_subtitle = "answering…"
            self.app.perform(self.app.answerer.answer(session, q, index, text))
            self.set_timer(3, self._reset_subtitle)    # still open: the answer was refused or there is a next step
            return
        self.armed = (q.fingerprint, index, text)
        self.query_one("#abox").border_subtitle = f"Enter again: answer “{q.rows[index].title}”"

    def _reset_subtitle(self):
        self.sending = None                 # the answer was refused or didn't take: it may be picked again
        if not self.armed:
            self.query_one("#abox").border_subtitle = HELP

    def _show_text_field(self):
        if not self.question:
            return
        index = self.query_one(OptionList).highlighted
        takes = index is not None and self.question.rows[index].takes_text and not self.question.rows[index].unavailable
        self.query_one(Input).set_class(takes, "shown")

    def action_back(self):
        if self.focused is self.query_one(Input):
            self.query_one(OptionList).focus()
        else:
            self.dismiss()
