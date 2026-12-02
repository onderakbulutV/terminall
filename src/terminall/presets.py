"""Project presets: the windows a piece of work needs (folders, and whether each runs Claude Code, Codex
or a plain shell) and the dashboard layout that goes with them, kept in ~/.config/terminall/presets.json.
No UI code.

Opening a preset is two steps. plan() says, item by item, what would happen: reuse a matching open
session or terminal, open a new window, or skip (the folder is gone). launch() then opens only what
the plan said to open, one window at a time, and reports each item on its own, so one failure
doesn't hide the others."""
from __future__ import annotations

import itertools
import json
import os
import re
import tempfile
from dataclasses import asdict, dataclass, field

from .messaging import clean_command
from .store import Store, terminal_key
from .system.terminal_app import TerminalGateway

KINDS = ("claude", "codex", "terminal")
KIND_LABEL = {"claude": "Claude Code", "codex": "Codex", "terminal": "Terminal"}
MAX_PRESETS = 100
MAX_ITEMS = 20

_ids = itertools.count(1)


@dataclass
class Item:
    folder: str
    kind: str              # claude | codex | terminal
    title: str = ""        # the window's title


@dataclass
class Preset:
    id: str
    name: str
    items: list[Item] = field(default_factory=list)
    layout: list[dict] | None = None     # the dashboard's panel layout, or None to leave it as it is


def check(data, clean_layout=None) -> tuple[Preset | None, str]:
    """A Preset from what the page or the file sent, or why it can't be one. clean_layout: the window
    settings' layout check (layouts are validated the same way as in Settings)."""
    if not isinstance(data, dict):
        return None, "not a preset"
    name = clean_command(str(data.get("name") or ""))[:80]
    if not name:
        return None, "it needs a name"
    items = []
    for raw in (data.get("items") or [])[:MAX_ITEMS] if isinstance(data.get("items"), list) else []:
        if not isinstance(raw, dict) or raw.get("kind") not in KINDS or not isinstance(raw.get("folder"), str):
            continue
        folder = os.path.expanduser(raw["folder"].strip())
        if not os.path.isabs(folder):
            continue
        items.append(Item(os.path.normpath(folder), raw["kind"], clean_command(str(raw.get("title") or ""))[:60]))
    if not items:
        return None, f"“{name}” has no windows (each needs an absolute folder and a kind)"
    layout = None
    if isinstance(data.get("layout"), list) and clean_layout:
        layout, problems = clean_layout(data["layout"])
        if problems:
            layout = None
    preset_id = data.get("id") if isinstance(data.get("id"), str) and re.fullmatch(r"[\w-]{1,40}", data["id"]) else ""
    return Preset(preset_id or f"p{next(_ids)}", name, items, layout), ""


def _same_place(a: str, b: str) -> bool:
    return bool(a and b) and os.path.realpath(a) == os.path.realpath(b)


def plan(store: Store, preset: Preset) -> list[dict]:
    """What opening the preset would do, item by item. Call with the store lock held."""
    used: set[str] = set()
    out = []
    for i, item in enumerate(preset.items):
        row = {"index": i, "folder": item.folder, "kind": item.kind, "kindLabel": KIND_LABEL[item.kind],
               "title": item.title}
        if not os.path.isdir(item.folder):
            row.update(action="skip", why="The folder doesn't exist.")
        else:
            match = _live_match(store, item, used)
            if match:
                used.add(match[0])
                row.update(action="reuse", key=match[0], why=f"{match[1]} is already open there.")
            else:
                row.update(action="open", why="Opens a new Terminal window"
                           + ("" if item.kind == "terminal" else f" and starts {item.kind}") + " there.")
        out.append(row)
    return out


def _live_match(store: Store, item: Item, used: set[str]) -> tuple[str, str] | None:
    """An open session (or, for a terminal, a plain terminal) of the same kind in the same folder."""
    if item.kind == "terminal":
        for t in store.terms:
            key = terminal_key(t["tty"])
            if key not in used and _same_place(t["cwd"], item.folder):
                return key, f"⌨ {t['label']}"
        return None
    for s in store.all_sessions():
        if s.live and s.agent == item.kind and s.sid not in used and _same_place(s.cwd, item.folder):
            return s.sid, s.name
    return None


def launch(gateway: TerminalGateway, rows: list[dict], preset: Preset) -> list[dict]:
    """Opens the windows the plan said to open. Returns a result per item (the plan's rows, updated)."""
    out = []
    for row in rows:
        row = dict(row)
        if row["action"] == "open":
            item = preset.items[row["index"]]
            ok, res = gateway.open_window(item.folder, item.kind, item.title)
            if ok:
                row.update(result="opened", tty=res, why=f"Opened {res}.")
            else:
                row.update(result="failed", why=f"Couldn't open it: {res}")
        elif row["action"] == "reuse":
            row.update(result="reused")
        else:
            row.update(result="skipped")
        out.append(row)
    return out


def from_store(store: Store, name: str, layout: list[dict] | None) -> Preset:
    """A preset of what is open now: every open Claude and Codex session and plain terminal."""
    items, seen = [], set()
    for s in store.all_sessions():
        if s.live and s.cwd and s.agent in ("claude", "codex") and (s.cwd, s.agent) not in seen:
            seen.add((s.cwd, s.agent))
            items.append(Item(s.cwd, s.agent, s.name[:60]))
    for t in store.terms:
        if t["cwd"] and (t["cwd"], "terminal") not in seen:
            seen.add((t["cwd"], "terminal"))
            items.append(Item(t["cwd"], "terminal", t["label"][:60]))
    return Preset(f"p{next(_ids)}", clean_command(name)[:80] or "Current windows", items[:MAX_ITEMS], layout)


class Presets:
    """Presets in memory, saved to `path` after every change (None: never saved — the demo and tests)."""

    def __init__(self, path: str | None, clean_layout=None):
        self.path, self.clean_layout = path, clean_layout
        self.presets: list[Preset] = []
        self.problems: list[str] = []
        if path and os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as fh:
                    raw = json.load(fh)
            except (OSError, ValueError) as e:
                self.problems.append(f"presets: couldn't read the file ({type(e).__name__})")
                raw = {}
            items = raw.get("presets") if isinstance(raw, dict) else None
            if not isinstance(items, list):
                if raw:
                    self.problems.append("presets: no preset list in the file — starting empty")
                items = []
            for item in items[:MAX_PRESETS]:
                preset, why = check(item, clean_layout)
                if preset:
                    self.presets.append(preset)
                else:
                    self.problems.append(f"presets: skipped one — {why}")

    def save(self) -> str:
        if not self.path:
            return ""
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(self.path), prefix=".presets-", suffix=".json")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump({"version": 1, "presets": [asdict(p) for p in self.presets]}, fh, ensure_ascii=False, indent=2)
            os.replace(tmp, self.path)
        except OSError as e:
            return f"Couldn't save the presets: {e.strerror or e}"
        return ""

    def find(self, preset_id: str) -> Preset | None:
        return next((p for p in self.presets if p.id == preset_id), None)

    def put(self, preset: Preset) -> str:
        old = self.find(preset.id)
        if old:
            self.presets[self.presets.index(old)] = preset
        elif len(self.presets) >= MAX_PRESETS:
            return f"At most {MAX_PRESETS} presets."
        else:
            while self.find(preset.id):
                preset.id = f"p{next(_ids)}"
            self.presets.append(preset)
        return self.save()

    def delete(self, preset_id: str) -> str:
        p = self.find(preset_id)
        if not p:
            return "No such preset."
        self.presets.remove(p)
        return self.save()

    def view(self) -> list[dict]:
        return [{"id": p.id, "name": p.name, "layout": p.layout is not None,
                 "items": [{"folder": i.folder, "kind": i.kind, "kindLabel": KIND_LABEL[i.kind], "title": i.title}
                           for i in p.items]} for p in self.presets]
