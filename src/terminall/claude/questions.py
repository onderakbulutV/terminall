"""Questions Claude Code asks on screen (permission prompts, AskUserQuestion, plan approval), read
from the text of the session's Terminal tab. Answering them is in answering.py.

Claude doesn't write a pending question to its transcript, so the screen is the only source. A
question is recognised only when its numbered menu is the last thing on screen; anything else
(an older menu above the input box, a layout this parser doesn't know) is left alone. Codex's prompts are
read by codex/questions.py into the same Question and Row; parse_for() picks the parser for a session's agent."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

CURSORS = ("❯", "›")                    # Claude Code's and Codex's menu cursor
_ROW = re.compile(r"^(\s*)([❯›]\s*)?(\d{1,2})\.\s+(\S.*)$")
_CHECKBOX = re.compile(r"^\[[ ✔✓xX×]\]\s")
# Lines above a question that belong to the conversation, not to the question box
_TRANSCRIPT = ("⏺", "⎿", "❯", "›", "✻", "✶", "✳", "✢", "·", "*")
# Rows that open a text field: their text is sent with the choice
_FREE_TEXT = ("Type something", "Tell Claude what to change")
MAX_FOOTER_LINES = 4    # hint lines (and the session name rule) allowed below the menu
MAX_CONTEXT_LINES = 40


@dataclass
class Row:
    number: int | None      # None for an unnumbered row (a multi-select's "Submit")
    label: str
    detail: list[str] = field(default_factory=list)
    unavailable: str = ""   # why terminALL can't pick this row ("" = it can); only Codex's parser sets it

    @property
    def takes_text(self) -> bool:
        return self.label.startswith(_FREE_TEXT)

    @property
    def title(self) -> str:
        return f"{self.number}. {self.label}" if self.number is not None else self.label


def answerable(agent: str, q: "Question") -> bool:
    """Can terminALL pick a choice in this question? Claude Code's questions, yes. A Codex prompt only when
    Codex's own parser read it and left at least one of its choices pickable (codex/questions.py)."""
    if agent == "claude":
        return True
    return q.agent == agent and any(not r.unavailable for r in q.rows)


def parse_for(agent: str, screen: str) -> "Question | None":
    """The question on a session's screen, read with its agent's parser."""
    if agent == "codex":
        from ..codex.questions import parse_codex_question   # codex/questions.py builds on this module
        return parse_codex_question(screen)
    return parse_question(screen)


@dataclass
class Question:
    context: list[str]      # what the question box shows above the choices, decoration removed
    rows: list[Row]
    cursor: int             # index of the row ❯ is on
    hint: str = ""          # the line under the menu ("Enter to select · …", "Esc to cancel · …")
    agent: str = "claude"   # whose parser read it
    kind: str = ""          # Codex: "command", "network", "edits", "question", … ("" when not recognised)
    note: str = ""          # Codex: why none of it can be answered from terminALL ("" when some of it can)

    @property
    def fingerprint(self) -> str:
        """Identifies the question and its choices (not where ❯ is): an answer is sent only while the
        screen still shows the same fingerprint."""
        parts = self.context + [r.title + "|" + " ".join(r.detail) for r in self.rows]
        return hashlib.sha1("\n".join(parts).encode()).hexdigest()[:16]

    @property
    def title(self) -> str:
        return self.context[0] if self.context else "Claude is asking"

    @property
    def prompt(self) -> str:
        """The question itself: the last line of text above the choices."""
        return self.context[-1] if self.context else ""


def _is_rule(line: str) -> bool:
    s = line.strip()
    return len(s) >= 3 and set(s) <= set("─╌━-")


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip())


def parse_question(screen: str) -> Question | None:
    """The question at the bottom of a Claude session's screen, or None."""
    lines = [ln.rstrip().replace("\xa0", " ") for ln in screen.splitlines()]
    while lines and not lines[-1].strip():
        lines.pop()
    last_row = next((i for i in range(len(lines) - 1, -1, -1) if _ROW.match(lines[i])), None)
    if last_row is None:
        return None
    num_col = _ROW.match(lines[last_row]).start(3)

    # the menu continues below its last numbered row with indented lines (a description, "Submit")
    end = last_row
    while end + 1 < len(lines) and lines[end + 1].strip() and _indent(lines[end + 1]) > num_col \
            and not _ROW.match(lines[end + 1]):
        end += 1
    # below the menu: only a few hint lines, and never another ❯ (an input box under an old menu)
    tail = [ln for ln in lines[end + 1:] if ln.strip()]
    if len(tail) > MAX_FOOTER_LINES or any(ln.lstrip().startswith(CURSORS) for ln in tail):
        return None

    # upwards: rows, their indented continuation lines and rules between rows
    start = last_row
    j = last_row - 1
    while j >= 0:
        ln = lines[j]
        if _ROW.match(ln) or (ln.strip() and _indent(ln) > num_col and not _is_rule(ln)):
            start = j
        elif _is_rule(ln) and j > 0 and (_ROW.match(lines[j - 1]) or _indent(lines[j - 1]) > num_col) \
                and lines[j - 1].strip():
            pass               # a rule inside the menu ("Chat about this" sits below one)
        else:
            break
        j -= 1

    rows: list[Row] = []
    cursor = None
    checkboxes = any(_CHECKBOX.match(m.group(4)) for m in map(_ROW.match, lines[start:end + 1]) if m)
    for ln in lines[start:end + 1]:
        m = _ROW.match(ln)
        if m:
            if m.group(2):
                cursor = len(rows)
            rows.append(Row(int(m.group(3)), m.group(4).strip()))
        elif _is_rule(ln):
            continue
        elif ln.lstrip().startswith(CURSORS) or (checkboxes and ln.strip() == "Submit"):
            if ln.lstrip().startswith(CURSORS):
                cursor = len(rows)
            rows.append(Row(None, ln.strip().lstrip("".join(CURSORS)).strip()))
        elif rows:
            rows[-1].detail.append(ln.strip())
    numbers = [r.number for r in rows if r.number is not None]
    if cursor is None or numbers != list(range(1, len(numbers) + 1)):
        return None

    # the question box: up to its top rule (a plan sits between dashed rules inside it) or the conversation
    context: list[str] = []
    above = lines[max(0, start - 200):start]
    for k in range(len(above) - 1, -1, -1):
        s = above[k].strip()
        if s.startswith(_TRANSCRIPT) or above[k].startswith("•"):   # Codex's conversation lines start at column 0
            break
        if set(s) == {"─"} and len(s) >= 3:
            higher = next((x.strip() for x in reversed(above[:k]) if x.strip()), "")
            if not (higher and set(higher) == {"╌"}):
                break
        if s and not _is_rule(above[k]):
            context.append(s)
    context = context[:MAX_CONTEXT_LINES][::-1]
    hint = next((ln.strip() for ln in tail if not _is_rule(ln)), "")
    return Question(context, rows, cursor, hint)
