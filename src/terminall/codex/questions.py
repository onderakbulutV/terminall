"""Prompts Codex shows on screen, read from the text of its Terminal tab, and which of their choices
terminALL may pick. Answering is in answering.py, with the keys a person would press: arrow keys to the
choice, then the one Enter that every Terminal send adds.

Checked against Codex 0.174.0: its approval and request_user_input overlays, and a live session in
Terminal.app. Each prompt is recognised by its own title at the top of the bottom pane and its own footer:

- a command approval: "Would you like to run the following command?" … "Press enter to confirm or esc to cancel";
- a network approval: "Do you want to approve network access to "host"?" (same footer);
- a file-change approval: "Would you like to make the following edits?" (same footer);
- a question: "Question 1/1 (1 unanswered)", its text, numbered options, "… | enter to submit answer | …".

Of an approval only the one-time choices can be picked here ("Yes, proceed", "No, …"), matched by their label,
never by their row number: a choice that stops Codex asking again stays in its window. Of a question only a
single question with plain options: a form with several questions, a question without options, an open notes
field and "None of the above" (its Enter opens a notes field) stay in its window too. Codex's shortcut letters
and digits are never sent: they pick a row at once, and the Enter the send adds would then land on whatever
Codex shows next. Other Codex menus are still shown as waiting for an answer, with nothing to pick."""
from __future__ import annotations

import re

from ..claude.questions import CURSORS, Question, Row, parse_question

_ROW = re.compile(r"^(\s*)([❯›]\s*)?(\d{1,2})\.\s+(\S.*)$")
QUESTION_TITLE = re.compile(r"^Question (\d+)/(\d+)\b")
NETWORK_TITLE = re.compile(r'^Do you want to approve network access to ".+"\?$')
TITLES = {
    "Would you like to run the following command?": "command",
    "Would you like to make the following edits?": "edits",
    "Would you like to grant these permissions?": "permissions",
    "Submit with unanswered questions?": "unanswered",
}
OTHER_TITLE = re.compile(r"^(Would you like to send input to .*terminal.*\?|Codex cannot display this form from .*)$")
# The one-time choices of each approval, by label (without the key in brackets after it)
ONE_TIME = {
    "command": ("Yes, proceed", "No, continue without running it", "No, and tell Codex what to do differently"),
    "network": ("Yes, just this once", "No, and tell Codex what to do differently"),
    "edits": ("Yes, proceed", "No, and tell Codex what to do differently"),
}
LASTING = ("don't ask again", "for this session", "in this session", "for this conversation", "in the future")
OTHER_OPTION = "None of the above"
_KEY = re.compile(r"\s*\([^()]*\)$")             # "(y)", "(esc)": the key Codex shows after a choice
_DESCRIPTION_GAP = re.compile(r"\s{2,}")         # a question's option and its description are columns
_HIDDEN_OPTIONS = re.compile(r"\boption \d+/\d+\b")
FOOTER_WORDS = ("to confirm", "to cancel", "to submit", "to interrupt", "to go back")
MAX_FOOTER_LINES = 3    # a narrow window wraps the question footer


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip())


def _is_rule(line: str) -> bool:
    s = line.strip()
    return len(s) >= 3 and set(s) <= set("─╌━-")


def _kind(title: str) -> str | None:
    if title in TITLES:
        return TITLES[title]
    if NETWORK_TITLE.match(title):
        return "network"
    if QUESTION_TITLE.match(title):
        return "question"
    if OTHER_TITLE.match(title):
        return "other"
    return None


def parse_codex_question(screen: str) -> Question | None:
    """The prompt at the bottom of a Codex session's screen, or None. Its rows say which choices terminALL
    may pick (Row.unavailable)."""
    lines = [ln.rstrip().replace("\xa0", " ") for ln in screen.splitlines()]
    while lines and not lines[-1].strip():
        lines.pop()
    if not lines:
        return None

    # the footer: the last lines, below a blank line or the menu
    end = k = len(lines)
    while (k > 0 and end - k < MAX_FOOTER_LINES and lines[k - 1].strip() and not _ROW.match(lines[k - 1])
           and not lines[k - 1].lstrip().startswith(CURSORS)):
        k -= 1
    footer = [ln.strip() for ln in lines[k:end]]
    hint = " ".join(footer)
    # the bottom pane: below the last line of the conversation (Codex writes those from column 0)
    top = next((i + 1 for i in range(k - 1, -1, -1) if lines[i].strip() and _indent(lines[i]) == 0
                and not _ROW.match(lines[i])), 0)
    at = next((i for i in range(top, k) if _kind(lines[i].strip())), None)
    if not footer or not any(w in hint.lower() for w in FOOTER_WORDS) or any(_indent(ln) == 0 for ln in lines[k:end]) \
            or at is None:
        return _unknown(screen)

    title = lines[at].strip()
    kind = _kind(title)
    body = lines[at + 1:k]
    i = 0
    header = []
    while i < len(body) and not _ROW.match(body[i]):
        header.append(body[i])
        i += 1
    rows: list[Row] = []
    cursor, num_col = None, None
    while i < len(body):
        ln = body[i]
        m = _ROW.match(ln)
        if m and num_col in (None, m.start(3)):
            num_col = m.start(3)
            if m.group(2):
                cursor = len(rows)
            rows.append(Row(int(m.group(3)), m.group(4).strip()))
        elif rows and ln.strip() and _indent(ln) > num_col:
            rows[-1].detail.append(ln.strip())         # a wrapped choice or its description
        else:
            break
        i += 1
    rest = [ln for ln in body[i:] if ln.strip()]       # below the choices: a notes field, or something unknown

    if kind == "question":
        title = QUESTION_TITLE.match(title).group(0)    # not "(1 unanswered)" or a countdown: they change
        for r in rows:
            label, *description = _DESCRIPTION_GAP.split(r.label, 1)
            r.label, r.detail = label, description + r.detail
    else:
        for r in rows:                                  # an approval's choice wraps in a narrow window
            r.label, r.detail = " ".join([r.label] + r.detail), []
    context = [title] + [ln.strip() for ln in header if ln.strip() and not _is_rule(ln)]
    q = Question(context, rows, cursor if cursor is not None else 0, hint, agent="codex", kind=kind)
    _mark(q, cursor is not None, bool(rest))
    return q


def _unknown(screen: str) -> Question | None:
    """A menu terminALL doesn't know (it is still a prompt waiting for an answer): nothing in it can be picked."""
    q = parse_question(screen)
    if q:
        q.agent, q.kind = "codex", ""
        _block(q, "terminALL doesn't know this Codex prompt")
    return q


def _block(q: Question, why: str) -> None:
    q.note = why
    for r in q.rows:
        r.unavailable = r.unavailable or why


def _mark(q: Question, has_cursor: bool, extra: bool) -> None:
    """Sets which rows terminALL may pick, and q.note when it may pick none."""
    hint = q.hint.lower()
    numbers = [r.number for r in q.rows]
    if not q.rows:
        return _block(q, "it asks for a typed answer" if q.kind == "question" else "it has no choices to pick")
    if not has_cursor or numbers != list(range(1, len(numbers) + 1)):
        return _block(q, "its choices aren't all visible on screen")
    if extra:
        return _block(q, "it shows more than terminALL can read")
    if q.kind in ONE_TIME:
        if "enter to confirm" not in hint:
            return _block(q, "its keys differ from the ones terminALL knows")
        for r in q.rows:
            label = _KEY.sub("", r.label).strip()
            if label not in ONE_TIME[q.kind]:
                r.unavailable = ("it changes what Codex asks from now on" if any(w in label for w in LASTING)
                                 else "terminALL doesn't know this choice")
    elif q.kind == "question":
        if QUESTION_TITLE.match(q.context[0]).group(2) != "1":
            return _block(q, "it is a form with several questions")
        if "enter to submit answer" not in hint or _HIDDEN_OPTIONS.search(hint):
            return _block(q, "not all of its choices fit on screen" if _HIDDEN_OPTIONS.search(hint)
                          else "its keys differ from the ones terminALL knows")
        for r in q.rows:
            if r.label == OTHER_OPTION:
                r.unavailable = "it opens a notes field in Codex"
    else:
        return _block(q, "terminALL doesn't answer this kind of Codex prompt yet")
    if all(r.unavailable for r in q.rows):
        q.note = "none of its choices can be picked from terminALL"
