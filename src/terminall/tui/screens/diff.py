"""Git diff views: a repo › folder › file tree with a live preview, and a full-screen file diff."""
from __future__ import annotations

import os
import threading

from rich.text import Text
from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical, VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Footer, Static, Tree

from ...changes import COMMITTED, NO_DIFF, ChangedFile, collect_changes, scope_for
from ...formatting import short_path
from ..render import diff_to_text, file_preview
from ..theme import STATUS_BADGE


def _badge(f: ChangedFile) -> tuple[str, str, str]:
    return STATUS_BADGE.get(f.badge, ("?", "#8b949e", ""))


def _counts(f: ChangedFile) -> str | None:
    return f"+{f.adds} −{f.dels}" if f.adds not in (None, "-") else None


def file_header(f: ChangedFile) -> Text:
    glyph, color, desc = _badge(f)
    h = Text()
    h.append(f"{os.path.basename(f.rel)}\n", style="bold #e6edf3")
    h.append(f"{short_path(f.abs)}\n", style="#6e7681")
    h.append(f"{glyph} {desc}", style=f"bold {color}")
    if _counts(f):
        h.append(f"   +{f.adds}", style="bold #7ee787")
        h.append(f" −{f.dels}", style="bold #ff7b72")
    if f.by:
        h.append(f"   ● edited by {f.by}", style="#8b949e")
    if f.old:
        h.append(f"\nold name: {f.old}", style="#79c0ff")
    h.append("\n\n")
    return h


def file_body(f: ChangedFile) -> Text:
    """The diff, or the file's contents when there is no diff to show."""
    if f.kind == NO_DIFF:
        return file_preview(f.abs)
    raw = f.diff()
    if not raw.strip() and f.kind == COMMITTED:
        body = Text("No change to this file found in recent commits — current contents:\n\n", style="#8b949e")
        body.append_text(file_preview(f.abs))
        return body
    return diff_to_text(raw)


def file_label(f: ChangedFile) -> Text:
    glyph, color, _ = _badge(f)
    label = Text()
    label.append(f"{glyph:<2}", style=f"bold {color}")
    label.append(os.path.basename(f.rel), style="bold #e6edf3" if f.kind != COMMITTED else "#c9d1d9")
    if _counts(f):
        label.append(f"  +{f.adds}", style="#7ee787")
        label.append(f" −{f.dels}", style="#ff7b72")
    if f.by:
        label.append(f"  ● {f.by}", style="#6e7681")
    return label


def repo_label(root: str, files: list[ChangedFile]) -> Text:
    label = Text()
    if not root:
        label.append("files outside git", style="bold #8b949e")
        return label
    dirty = sum(1 for f in files if f.uncommitted)
    label.append(f"⎇ {os.path.basename(root)}", style="bold #79c0ff")
    label.append(f"  {dirty} uncommitted" if dirty else "  clean", style="#e3b341" if dirty else "#3fb950")
    if len(files) - dirty:
        label.append(f" · {len(files) - dirty} committed edits", style="#6e7681")
    return label


class DiffFileScreen(ModalScreen):
    BINDINGS = [Binding("escape", "dismiss", "Back"), Binding("y", "dismiss", "Back"),
                Binding("ctrl+c", "app.quit", "Quit", priority=True)]
    CSS = """
    DiffFileScreen { align: center middle; background: #010409 70%; }
    #fbox { width: 96%; height: 96%; border: round #79c0ff; background: #0d1117; border-title-color: #79c0ff;
            border-subtitle-color: #8b949e; }
    #ftext { padding: 0 1; }
    """

    def __init__(self, f: ChangedFile, body: Text):
        super().__init__()
        self.file, self.body = f, body

    def compose(self) -> ComposeResult:
        with VerticalScroll(id="fbox"):
            yield Static(self.body, id="ftext")
        yield Footer()

    def on_mount(self):
        f = self.file
        _, _, desc = _badge(f)
        box = self.query_one("#fbox")
        box.border_title = f"{_badge(f)[0]} {f.rel}" + (f"  ·  ⎇ {os.path.basename(f.root)}" if f.root else "")
        box.border_subtitle = desc + (f"  ·  {_counts(f)}" if _counts(f) else "") + "   ·   Esc/y: back to list"
        box.focus()


class DiffScreen(ModalScreen):
    BINDINGS = [Binding("escape", "dismiss", "Close"), Binding("d", "dismiss", "Close"),
                Binding("y", "open_full", "View changes"), Binding("t", "toggle_scope", "Scope: selected/all"),
                Binding("ctrl+c", "app.quit", "Quit", priority=True)]
    CSS = """
    DiffScreen { align: center middle; background: #010409 70%; }
    #dbox { width: 96%; height: 94%; border: round #79c0ff; background: #0d1117; border-title-color: #79c0ff;
            border-subtitle-color: #8b949e; }
    #dtree { width: 42%; height: 1fr; background: #0d1117; border-right: solid #30363d; padding: 0 1; }
    #dprev { width: 58%; height: 1fr; }
    #dprevtxt { padding: 0 1; }
    Tree > .tree--cursor { background: #1f6feb 45%; }
    """

    def __init__(self, key: str | None):
        super().__init__()
        self.key = key
        self.all_repos = False
        self._bodies: dict[str, Text] = {}
        self._wanted: str | None = None   # path whose preview should win when several are loading

    def compose(self) -> ComposeResult:
        with Vertical(id="dbox"):
            with Horizontal():
                yield Tree("changes", id="dtree")
                with VerticalScroll(id="dprev"):
                    yield Static(Text("Loading…", style="#6e7681"), id="dprevtxt")
        yield Footer()

    def on_mount(self):
        tree = self.query_one("#dtree", Tree)
        tree.show_root = False
        tree.guide_depth = 2
        tree.focus()
        self.reload()

    # ---- data
    def reload(self):
        self._bodies.clear()
        self.query_one("#dbox").border_title = "Git changes · loading…"
        threading.Thread(target=self._load, daemon=True).start()

    def _load(self):
        store = self.app.store
        label, roots, edits = scope_for(store, self.key, self.all_repos)
        files = collect_changes(store, roots, edits)
        self.app.call_from_thread(self._fill, label, files)

    def _fill(self, label: str, files: list[ChangedFile]):
        tree = self.query_one("#dtree", Tree)
        tree.clear()
        groups: dict[str, list[ChangedFile]] = {}
        for f in files:
            groups.setdefault(f.root or "", []).append(f)

        def order(root: str):   # repos with uncommitted changes first, files outside git last
            return root == "", -sum(1 for f in groups[root] if f.uncommitted), root

        first = None
        for root in sorted(groups, key=order):
            repo_node = tree.root.add(repo_label(root, groups[root]), expand=True)
            folders = {}
            for f in sorted(groups[root], key=lambda x: (os.path.dirname(x.rel), os.path.basename(x.rel))):
                folder = os.path.dirname(f.rel) if root else short_path(os.path.dirname(f.rel))
                if folder not in folders:
                    folders[folder] = repo_node.add(Text(f"{folder or '.'}/", style="#8b949e"), expand=True)
                leaf = folders[folder].add_leaf(file_label(f), data=f)
                first = first or leaf
        if not files:
            tree.root.add_leaf(Text("No changed files in this scope  (t: all repos)", style="#6e7681"))
        uncommitted = sum(1 for f in files if f.uncommitted)
        box = self.query_one("#dbox")
        box.border_title = f"Git changes · {label} · {uncommitted} uncommitted · {len(files)} files"
        box.border_subtitle = ("↑/↓ move · ←/→ fold/unfold · y/Enter: view changes full screen · "
                               f"t: {'selected only' if self.all_repos else 'all'} · Esc: close")
        if first is not None:
            self.call_after_refresh(tree.move_cursor, first)
            self._preview(first.data)
        else:
            self.query_one("#dprevtxt", Static).update(Text(""))

    def _body(self, f: ChangedFile) -> Text:
        if f.abs not in self._bodies:
            self._bodies[f.abs] = file_body(f)
        return self._bodies[f.abs]

    # ---- preview
    def _preview(self, f: ChangedFile):
        self._wanted = f.abs

        def work():
            body = self._body(f)
            if self._wanted == f.abs:
                text = file_header(f)
                text.append_text(body)
                self.app.call_from_thread(self._show, f.abs, text)

        threading.Thread(target=work, daemon=True).start()

    def _show(self, path: str, text: Text):
        if self._wanted == path:
            self.query_one("#dprevtxt", Static).update(text)
            self.query_one("#dprev").scroll_home(animate=False)

    def on_tree_node_highlighted(self, event):
        if event.node.data:
            self._preview(event.node.data)

    def on_tree_node_selected(self, event):
        if event.node.data:
            self.action_open_full()

    def action_open_full(self):
        node = self.query_one("#dtree", Tree).cursor_node
        while node is not None and not node.data and node.children:
            node = node.children[0]     # on a folder/repo node: open its first file
        if not node or not node.data:
            return
        f = node.data
        text = file_header(f)
        text.append_text(self._body(f))
        self.app.push_screen(DiffFileScreen(f, text))

    def action_toggle_scope(self):
        self.all_repos = not self.all_repos
        self.reload()
