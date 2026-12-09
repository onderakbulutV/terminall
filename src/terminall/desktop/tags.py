"""Session tags: a list of tag names (release, developer…) and the sessions each one is on, kept in
~/.config/terminall/session-tags.json next to the window's settings. No UI code.

A tag has an id that never changes and a name that can be changed, so renaming a tag renames it on every
session at once. Sessions are named by their tag owner (Store.tag_owner): a Claude Code session or a Codex
thread keeps its tags when it closes and opens again; a terminal shell, or a Codex window whose thread
isn't known for sure, keeps them while that process runs. Owners that terminALL couldn't recognise after a
restart are kept in memory only, until the window closes.

Every change is checked, written to the file in one step and only then applied, so a failed write leaves
the tags as they were and says why. Without a path (tests, the demo) nothing is written."""
from __future__ import annotations

import json
import os
import re
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass

FILE_NAME = "session-tags.json"
VERSION = 1
MAX_TAGS = 100
MAX_NAME = 32
MAX_OWNER = 200
ID_RE = re.compile(r"t[0-9a-f]{8}")
CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")


@dataclass(frozen=True)
class Tag:
    id: str
    name: str


def clean_name(value) -> tuple[str, str]:
    """A tag name from what the page sent, and why it can't be one ("" when it can)."""
    if not isinstance(value, str):
        return "", "A tag needs a name."
    name = " ".join(CONTROL_RE.sub(" ", value).split())
    if not name:
        return "", "A tag needs a name."
    if len(name) > MAX_NAME:
        return "", f"Keep tag names to {MAX_NAME} characters."
    return name, ""


class Tags:
    def __init__(self, path: str | None):
        self.path = path
        self.problems: list[str] = []
        self._lock = threading.Lock()
        self._tags: list[Tag] = []
        self._saved: dict[str, list[str]] = {}       # owner -> tag ids, written to the file
        self._memory: dict[str, list[str]] = {}      # owner -> tag ids, kept until the window closes
        self._load()

    # ------------------------------------------------------------------ reading
    def _load(self) -> None:
        if not self.path or not os.path.exists(self.path):
            return                                    # no file yet: no tags, and nothing else changes
        try:
            with open(self.path, encoding="utf-8") as fh:
                raw = json.load(fh)
        except OSError as e:
            # it may be fine but unreadable right now: never overwrite what couldn't be read
            self.problems.append(f"Couldn't read the session tags ({e.strerror or e}). Tags can't be saved until "
                                 "terminALL restarts.")
            self.path = None
            return
        except ValueError:
            raw = None
        if isinstance(raw, dict) and isinstance(raw.get("version"), int) and raw["version"] > VERSION:
            self.problems.append("The session tags were saved by a newer terminALL. They aren't shown, and changes "
                                 "to tags won't be saved, so that file stays as it is.")
            self.path = None
            return
        if not (isinstance(raw, dict) and isinstance(raw.get("tags"), list)):
            self._keep_unreadable()
            return
        seen_ids, seen_names = set(), set()
        for item in raw["tags"][:MAX_TAGS]:
            name, why = clean_name(item.get("name") if isinstance(item, dict) else None)
            tag_id = item.get("id") if isinstance(item, dict) else None
            if why or not isinstance(tag_id, str) or not ID_RE.fullmatch(tag_id) or tag_id in seen_ids \
                    or name.casefold() in seen_names:
                self.problems.append("Skipped a session tag that couldn't be read.")
                continue
            seen_ids.add(tag_id)
            seen_names.add(name.casefold())
            self._tags.append(Tag(tag_id, name))
        sessions = raw.get("sessions") if isinstance(raw.get("sessions"), dict) else {}
        for owner, ids in sessions.items():
            if isinstance(owner, str) and 0 < len(owner) <= MAX_OWNER and isinstance(ids, list):
                kept = self._known([i for i in ids if isinstance(i, str)], seen_ids)
                if kept:
                    self._saved[owner] = kept

    def _keep_unreadable(self) -> None:
        """The file isn't session tags as terminALL writes them: move it aside, so the next save can't
        overwrite what someone may still want, and start empty."""
        aside = os.path.join(os.path.dirname(self.path),
                             time.strftime("session-tags.unreadable-%Y%m%d-%H%M%S.json"))
        try:
            os.replace(self.path, aside)
        except OSError as e:
            self.problems.append(f"Couldn't read the session tags, or move them aside ({e.strerror or e}). Tags "
                                 "can't be saved until terminALL restarts.")
            self.path = None
            return
        self.problems.append(f"Couldn't read the session tags. The file was kept as {os.path.basename(aside)} "
                             "and tags start empty.")

    def _known(self, ids: list[str], known: set[str]) -> list[str]:
        """ids that name a tag, once each, in the tag list's order."""
        wanted = set(ids)
        return [i for i in self._order() if i in wanted and i in known]

    def _order(self) -> list[str]:
        return [t.id for t in self._tags]

    def catalog(self) -> list[dict]:
        """Every tag, with how many sessions it is on."""
        with self._lock:
            counts = {t.id: 0 for t in self._tags}
            for ids in list(self._saved.values()) + list(self._memory.values()):
                for i in ids:
                    counts[i] = counts.get(i, 0) + 1
            return [{"id": t.id, "name": t.name, "count": counts[t.id]} for t in self._tags]

    def of(self, owner: str) -> list[str]:
        """The ids of the tags on one owner, in the tag list's order."""
        with self._lock:
            return list(self._memory.get(owner) or self._saved.get(owner) or [])

    def labels(self) -> dict[str, list[str]]:
        """owner -> the names of its tags, for drawing the dashboard."""
        with self._lock:
            names = {t.id: t.name for t in self._tags}
            return {owner: [names[i] for i in ids] for owner, ids in {**self._saved, **self._memory}.items() if ids}

    def chips(self) -> dict[str, list[list[str]]]:
        """owner -> [[tag id, name], …] of its tags, for drawing the dashboard (the id gives a tag its colour)."""
        with self._lock:
            names = {t.id: t.name for t in self._tags}
            return {owner: [[i, names[i]] for i in ids] for owner, ids in {**self._saved, **self._memory}.items() if ids}

    def owners(self) -> list[str]:
        with self._lock:
            return list({**self._saved, **self._memory})

    # ------------------------------------------------------------------ changing
    def create(self, name) -> tuple[Tag | None, str]:
        name, why = clean_name(name)
        if why:
            return None, why
        with self._lock:
            if self._named(name):
                return None, f"There is already a tag called “{self._named(name).name}”."
            if len(self._tags) >= MAX_TAGS:
                return None, f"At most {MAX_TAGS} tags."
            ids = set(self._order())
            tag = Tag(_new_id(ids), name)
            why = self._commit(self._tags + [tag], self._saved)
            return (None, why) if why else (tag, "")

    def rename(self, tag_id, name) -> str:
        name, why = clean_name(name)
        if why:
            return why
        with self._lock:
            old = self._find(tag_id)
            if not old:
                return "That tag no longer exists."
            other = self._named(name)
            if other and other.id != old.id:
                return f"There is already a tag called “{other.name}”."
            if old.name == name:
                return ""
            return self._commit([Tag(t.id, name) if t.id == old.id else t for t in self._tags], self._saved)

    def delete(self, tag_id) -> tuple[int, str]:
        """Removes the tag and takes it off every session it is on, shown or not. Returns that number."""
        with self._lock:
            tag = self._find(tag_id)
            if not tag:
                return 0, "That tag no longer exists."
            saved = _without(self._saved, tag.id)
            memory = _without(self._memory, tag.id)
            count = sum(1 for ids in list(self._saved.values()) + list(self._memory.values()) if tag.id in ids)
            why = self._commit([t for t in self._tags if t.id != tag.id], saved)
            if why:
                return 0, why
            self._memory = memory
            return count, ""

    def assign(self, owner: str, tag_ids, durable: bool) -> str:
        """Sets the whole list of tags on one owner (the tag picker saves its checklist in one go). Asking
        for what is already there changes nothing, so a retried save is harmless."""
        if not isinstance(owner, str) or not owner or len(owner) > MAX_OWNER:
            return "This row can't have tags."
        ids = tag_ids if isinstance(tag_ids, list) else []
        with self._lock:
            known = set(self._order())
            if any(not isinstance(i, str) or i not in known for i in ids):
                return "A tag in the list was deleted meanwhile — check the list and save again."
            kept = self._known(ids, known)
            if not durable:
                memory = {k: v for k, v in self._memory.items() if k != owner}
                if kept:
                    memory[owner] = kept
                self._memory = memory
                return ""
            saved = {k: v for k, v in self._saved.items() if k != owner}
            if kept:
                saved[owner] = kept
            if saved == self._saved:
                return ""
            return self._commit(self._tags, saved)

    def adopt(self, old: str, new: str) -> str:
        """A Codex window's thread became known for sure: the tags given to the window move to the thread
        (added to the thread's own), and the window's own entry goes."""
        with self._lock:
            moved = (self._memory.get(old) or []) + (self._saved.get(old) or [])
            if not moved or old == new:
                return ""
            ids = self._known((self._saved.get(new) or []) + moved, set(self._order()))
            saved = {k: v for k, v in self._saved.items() if k not in (old, new)}
            saved[new] = ids
            why = self._commit(self._tags, saved)
            if not why:
                self._memory.pop(old, None)
            return why

    def forget(self, owners) -> str:
        """Drops the tags of owners that are gone for good (a shell or a Codex window that has exited)."""
        gone = set(owners)
        with self._lock:
            self._memory = {k: v for k, v in self._memory.items() if k not in gone}
            saved = {k: v for k, v in self._saved.items() if k not in gone}
            return self._commit(self._tags, saved) if saved != self._saved else ""

    # ------------------------------------------------------------------ internals (lock held)
    def _find(self, tag_id) -> Tag | None:
        return next((t for t in self._tags if t.id == tag_id), None) if isinstance(tag_id, str) else None

    def _named(self, name: str) -> Tag | None:
        return next((t for t in self._tags if t.name.casefold() == name.casefold()), None)

    def _commit(self, tags: list[Tag], saved: dict[str, list[str]]) -> str:
        """Writes the new state, then uses it. A failed write keeps the old state and says why."""
        if self.path:
            try:
                folder = os.path.dirname(self.path)
                os.makedirs(folder, exist_ok=True)
                fd, tmp = tempfile.mkstemp(prefix=".session-tags-", suffix=".json", dir=folder)
                try:
                    with os.fdopen(fd, "w", encoding="utf-8") as fh:
                        json.dump({"version": VERSION, "tags": [{"id": t.id, "name": t.name} for t in tags],
                                   "sessions": saved}, fh, ensure_ascii=False, indent=2)
                        fh.write("\n")
                    os.replace(tmp, self.path)
                except BaseException:
                    if os.path.exists(tmp):
                        os.remove(tmp)
                    raise
            except OSError as e:
                return f"Couldn't save the tags: {e.strerror or e}. Nothing was changed."
        self._tags, self._saved = list(tags), dict(saved)
        return ""


def _without(assignments: dict[str, list[str]], tag_id: str) -> dict[str, list[str]]:
    out = {}
    for owner, ids in assignments.items():
        kept = [i for i in ids if i != tag_id]
        if kept:
            out[owner] = kept
    return out


def _new_id(taken: set[str]) -> str:
    while True:
        tag_id = "t" + uuid.uuid4().hex[:8]
        if tag_id not in taken:
            return tag_id
