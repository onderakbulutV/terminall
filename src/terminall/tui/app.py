"""The dashboard application: layout, key bindings and the refresh loop.

Data is refreshed on a background thread (Store.refresh). Rendering happens on the UI thread with
the store lock held, in one place: render_all(). Panels draw only from what they are handed."""
from __future__ import annotations

import threading
import time

from textual.app import App, ComposeResult, ScreenStackError
from textual import events
from textual.binding import Binding
from textual.containers import Grid
from textual.css.query import NoMatches
from textual.widgets import DataTable, Footer

from .. import config
from ..answering import Answerer
from ..claude.format_check import warning_text
from ..claude.questions import answerable
from ..claude.session import AGENT_LABEL, RAW_WAITING
from ..commands import CommandRunner
from ..messaging import ClaudeMessenger, Outcome, Step, TerminalMessenger
from ..notifications import Notifier
from ..store import Store, is_terminal_key
from ..system.terminal_app import TerminalGateway
from .command_bar import CommandBar
from .panels.commits import CommitsTable
from .panels.details import DetailsPanel
from .panels.feed import LiveFeed
from .panels.files import FilesTable
from .panels.header import StatusBar
from .panels.sessions import SessionsTable
from .screens.answer import AnswerScreen
from .screens.diff import DiffScreen
from .screens.replies import ReplyScreen

ANIMATION_INTERVAL = 0.16
NEW_WINDOW_WAIT = 30     # seconds to wait for a window opened with /create to appear in the table


class TerminallApp(App):
    TITLE = "terminALL"
    CSS = """
    Screen { background: #0d1117; }
    #bottom { layout: grid; grid-size: 2 2; grid-columns: 1fr 1fr; grid-rows: 1fr 1fr; height: 1fr; }
    #bottom > * { width: 1fr; height: 1fr; }
    DataTable { background: #0d1117; }
    DataTable > .datatable--cursor { background: #1f6feb 40%; }
    DataTable > .datatable--header { background: #161b22; color: #8b949e; text-style: bold; }
    """
    BINDINGS = [
        Binding("ctrl+c", "quit", "Quit", priority=True),
        Binding("i", "focus_message", "Write"),
        Binding("y", "show_replies", "Replies"),
        Binding("q", "answer", "Answer"),
        Binding("d", "show_diff", "Git diff"),
        Binding("t", "toggle_files", "Files: selected/all"),
        Binding("f", "toggle_feed", "Feed: selected/all"),
        Binding("a", "toggle_closed", "Closed"),
        Binding("slash", "focus_command", "Command (/)"),
        Binding("escape", "back_to_table", "Back to table", show=False),
    ]
    # While a view (replies / git diff) is open, these main-screen keys must not fire behind it
    MAIN_ACTIONS = {"focus_message", "show_replies", "answer", "show_diff", "toggle_files", "toggle_feed",
                    "toggle_closed", "focus_command", "back_to_table"}

    def __init__(self, store: Store, gateway: TerminalGateway, interval: float = 1.0,
                 warnings: list[str] | None = None):
        super().__init__()
        self.store = store
        self.gateway = gateway
        self.interval = interval
        self.warnings = warnings or []          # problems in the config file, shown once at start
        self.claude = ClaudeMessenger(store, gateway)
        self.terminal = TerminalMessenger(store, gateway, own_tty=store.own_tty)
        self.commands = CommandRunner(store, gateway, own_tty=store.own_tty)
        self.answerer = Answerer(store, gateway)
        self.notifier = Notifier(gateway)
        self.selected: str | None = None       # row key: session id or terminal key
        self.include_closed = False            # a: show closed sessions
        self.files_all = True                  # t: recently edited files — all / selected only
        self.feed_all = True                   # f: live feed — all / selected only
        self.tick = 0
        self._refreshing = False
        self._select_tty: tuple[str, float] | None = None   # select a window opened with /create
        self._format_issues: tuple[str, ...] = ()            # format warnings already shown as a toast
        self.restart_requested = False                       # /restart: the CLI starts terminALL again

    def compose(self) -> ComposeResult:
        yield StatusBar(id="bar")
        yield SessionsTable(id="sessions")
        with Grid(id="bottom"):
            yield DetailsPanel(id="details")
            yield FilesTable(id="files")
            yield LiveFeed(id="feed")
            yield CommitsTable(id="commits")
        yield CommandBar(self.store, self.claude, self.terminal, self.commands, id="cmdrow")
        yield Footer()

    def on_mount(self):
        for w in self.warnings:
            self.notify(w, title="Config file", severity="warning", timeout=12)
        self.refresh_data()
        self.set_interval(self.interval, self.refresh_data)
        self.set_interval(ANIMATION_INTERVAL, self.animate)

    # ------------------------------------------------------------------ refresh loop
    def refresh_data(self):
        if self._refreshing:
            return
        self._refreshing = True
        threading.Thread(target=self._refresh_in_background, daemon=True).start()

    def _refresh_in_background(self):
        notices = []
        try:
            self.store.refresh()
            with self.store.lock:
                notices = self.notifier.check(self.store.sessions, time.time())
        finally:
            self._refreshing = False
        if notices:
            threading.Thread(target=self.notifier.send, args=(notices,), daemon=True).start()
        if not self.is_running:          # the app quit during the refresh
            return
        self.call_from_thread(self.render_all)
        self.call_from_thread(self._refresh_open_view)

    def _refresh_open_view(self):
        try:
            screen = self.screen
        except ScreenStackError:
            return                  # the app is shutting down
        if isinstance(screen, (ReplyScreen, AnswerScreen)):
            screen.reload()

    def render_all(self):
        try:
            self._render_all()
        except NoMatches:
            pass    # a refresh finished while the app was shutting down: there is nothing left to draw

    def _render_all(self):
        now = time.time()
        with self.store.lock:
            self.query_one(StatusBar).show(self.store, now)
            self._warn_about_format()
            table = self.query_one(SessionsTable)
            self.selected = table.show(self.store, self.selected, self.include_closed, now, self.tick)
            self._select_new_window(table, now)
            self.query_one(FilesTable).show(self.store, self.selected, self.files_all, now)
            self.query_one(CommitsTable).show(self.store.commits, now)
            self.query_one(DetailsPanel).show(self.store, self.selected, now)
            self._load_feed()
            self.query_one(CommandBar).update_title(self.selected)
        self.query_one(LiveFeed).paint(self.selected, self.tick)

    def _warn_about_format(self):
        """A toast once each time the format warnings change; the header keeps showing them."""
        issues = tuple(self.store.format_issues)
        if issues != self._format_issues:
            self._format_issues = issues
            if issues:
                self.notify(warning_text(list(issues), self.store.claude_version), title="Claude Code format",
                            severity="warning", timeout=20)

    def _load_feed(self):
        feed = self.query_one(LiveFeed)
        feed.set_items(self.store.flow(time.time() - config.FEED_WINDOW, None if self.feed_all else self.selected),
                       self.feed_all)

    def _select_new_window(self, table: SessionsTable, now: float):
        if not self._select_tty:
            return
        tty, since = self._select_tty
        key = table.key_for_tty(self.store, tty)
        if key:
            self.selected = key
            table.select_key(key)
            self._select_tty = None
        elif now - since > NEW_WINDOW_WAIT:
            self._select_tty = None

    def animate(self):
        """Spinners and fresh-line highlights; the feed repaints only while something on it moves."""
        self.tick += 1
        if self.tick % 2:
            return
        try:
            feed = self.query_one(LiveFeed)
            if feed.animating:
                feed.paint(self.selected, self.tick)
            self.query_one(SessionsTable).spin(self.tick // 2)
        except NoMatches:
            pass    # the timer fired while the app was shutting down

    # ------------------------------------------------------------------ copying text
    def on_text_selected(self, event: events.TextSelected):
        """Copy on select: Terminal.app keeps ⌘C for itself and can't see the app's own selection,
        so text selected with the mouse goes to the clipboard as soon as the button is released."""
        text = self.screen.get_selected_text()
        if not text:
            return
        self.copy_to_clipboard(text)          # OSC 52, for terminals that support it

        def copy():
            ok, msg = self.gateway.copy_to_clipboard(text)
            if ok:
                self.call_from_thread(self.notify, f"Copied {len(text):,} characters", timeout=2)
            else:
                self.call_from_thread(self.notify, f"Could not copy: {msg}", severity="error")
        threading.Thread(target=copy, daemon=True).start()

    # ------------------------------------------------------------------ selection
    def on_data_table_row_highlighted(self, event: DataTable.RowHighlighted):
        if event.data_table.id != "sessions" or event.row_key is None:
            return
        self.selected = event.row_key.value
        now = time.time()
        with self.store.lock:
            self.query_one(DetailsPanel).show(self.store, self.selected, now)
            self.query_one(CommandBar).update_title(self.selected)
            self.query_one(FilesTable).show(self.store, self.selected, self.files_all, now)

    def on_data_table_row_selected(self, event: DataTable.RowSelected):
        if event.data_table.id == "sessions":
            self.action_focus_message()

    # ------------------------------------------------------------------ steps from the bottom bar
    def perform(self, step: Step):
        """Shows a step's notice and runs its work off the UI thread, then shows the result."""
        if step.notice and step.notice.restart:
            self.restart_requested = True
            self.exit()
            return
        if step.notice and step.notice.message:
            self._notify(step.notice)
        with self.store.lock:
            self.query_one(CommandBar).update_title(self.selected)
        if step.work:
            def run():
                outcome = step.work()
                if self.is_running:     # the app may have quit while the work ran: nothing left to show it in
                    self.call_from_thread(self._finish, outcome)
            threading.Thread(target=run, daemon=True).start()

    def _finish(self, outcome: Outcome):
        if outcome.message:
            self._notify(outcome)
        if outcome.restore_text:
            self.query_one(CommandBar).restore(outcome.restore_text)
        if outcome.select_tty:
            self._select_tty = (outcome.select_tty, time.time())
        with self.store.lock:
            self.query_one(CommandBar).update_title(self.selected)
        self.refresh_data()

    def _notify(self, o: Outcome):
        self.notify(o.message, title=o.title or "", severity=o.severity, timeout=o.timeout)

    # ------------------------------------------------------------------ actions
    def action_focus_message(self):
        with self.store.lock:
            self.query_one(CommandBar).update_title(self.selected)
        self.query_one(CommandBar).focus_message()

    def action_focus_command(self):
        self.query_one(CommandBar).focus_command()

    def action_back_to_table(self):
        if self.query_one(CommandBar).close_menu():    # Esc first closes the suggestion list
            return
        for outcome in self.query_one(CommandBar).cancel_pending():
            self._notify(outcome)
        with self.store.lock:
            self.query_one(CommandBar).update_title(self.selected)
        self.query_one(SessionsTable).focus()

    def action_show_replies(self):
        if is_terminal_key(self.selected):
            self.notify("Terminals have no replies view — the screen is in the Details panel", timeout=4)
        elif self.selected:
            self.push_screen(ReplyScreen(self.selected))

    def action_answer(self):
        if not self.selected or is_terminal_key(self.selected):
            self.notify("Select a Claude or Codex session that is asking something", timeout=4)
            return
        with self.store.lock:
            s = self.store.find_session(self.selected)
            q = self.store.find_question(self.selected)
        if q and not answerable(s.agent, q):
            why = f" ({q.note})" if q.note else ""
            self.notify(f"{s.name} is asking: {q.prompt or q.title} — terminALL can't answer this "
                        f"{AGENT_LABEL.get(s.agent, s.agent)} prompt{why}; /focus opens its window",
                        severity="warning", timeout=8)
        elif q:
            self.push_screen(AnswerScreen(self.selected))
        elif s and s.live and s.status == RAW_WAITING:
            self.notify(f"{s.name} is waiting for an answer, but terminALL can't read its question here "
                        "(only Terminal.app tabs can be read) — /focus opens its window", severity="warning", timeout=8)
        else:
            self.notify(f"{s.name if s else 'This session'} isn't asking anything right now", timeout=4)

    def action_show_diff(self):
        self.push_screen(DiffScreen(self.selected))

    def action_toggle_files(self):
        self.files_all = not self.files_all
        self.notify("Recently edited files: " + ("all" if self.files_all else "selected session only"), timeout=2)
        with self.store.lock:
            self.query_one(FilesTable).show(self.store, self.selected, self.files_all, time.time())

    def action_toggle_feed(self):
        self.feed_all = not self.feed_all
        self.notify("Live feed: " + ("all" if self.feed_all else "selected session only"), timeout=2)
        with self.store.lock:
            self._load_feed()
        self.query_one(LiveFeed).paint(self.selected, self.tick)

    def action_toggle_closed(self):
        self.include_closed = not self.include_closed
        self.query_one(SessionsTable).force_rebuild()
        self.render_all()

    def check_action(self, action: str, parameters) -> bool:
        return not (action in self.MAIN_ACTIONS and len(self.screen_stack) > 1)
