"""Prompts Codex shows on screen (codex/questions.py): which ones are recognised, and which of their choices
terminALL may pick. The screens are synthetic, shaped like Codex 0.174.0's overlays in an 80-column
Terminal.app tab. Answering them is in test_codex_sessions.py."""
import pytest

from terminall.claude.questions import answerable, parse_for, parse_question
from terminall.codex.questions import parse_codex_question

from test_questions import CODEX_APPROVAL, CODEX_IDLE, PERMISSION

# A narrow window: a progress line above the title, and the second choice wraps
COMMAND = """› Run the tests in the scratch folder.

• I’ll run the command as written.

    ▸ Running touch notes.txt

  Would you like to run the following command?

  Environment: local

  Reason: Allow `touch notes.txt` to write in the read-only workspace?

  $ touch notes.txt


› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with `touch notes.txt`
     (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
"""

EDITS = """• I’ll add the note.

  Would you like to make the following edits?

  Description: Apply proposed file edits
  Destination: /tmp/proj/notes.txt

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for these files (a)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
"""

NETWORK = """• Checking the site.

  Do you want to approve network access to "example.com"?

  Reason: network request blocked



› 1. Yes, just this once (y)
  2. Yes, and allow this host for this conversation (a)
  3. Yes, and allow this host in the future (p)
  4. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
"""

PERMISSIONS = """• I need more access.

  Would you like to grant these permissions?

  Reason: need workspace access

  Permission rule: network; read `/tmp/readme.txt`


› 1. Yes, grant these permissions for this turn (y)
  2. Yes, grant for this turn with strict auto review (r)
  3. Yes, grant these permissions for this session (a)
  4. No, continue without permissions (d)

  Press enter to confirm or esc to cancel
"""

QUESTION = """› Ask me which colour I prefer.
  Use your question tool.


  Question 1/1 (1 unanswered)
  Which colour do you prefer?

  › 1. Red (Recommended)  Select red.
    2. Green              Select green.
    3. Blue               Select blue.
    4. None of the above  Optionally, add details in notes (tab)

  tab to add notes | enter to submit answer | esc to interrupt
"""

TWO_QUESTIONS = """› Plan the release.

  Question 1/2 (2 unanswered)
  Choose an option.

  › 1. Option 1  First choice.
    2. Option 2  Second choice.

  tab to add notes | enter to submit answer | ←/→ to navigate questions | esc to interrupt
"""

TYPED = """› Plan the release.

  Question 1/1 (1 unanswered)
  Share details.

  › Type your answer (optional)



  enter to submit answer | esc to interrupt
"""

NOTES_OPEN = QUESTION.replace("  tab to add notes | enter to submit answer | esc to interrupt",
                              "  › Add notes\n\n\n  tab or esc to clear notes | enter to submit answer")

HIDDEN = """› Plan the release.

  Question 1/1 (1 unanswered)
  What would you like to do next?

    2. Run tests      Pick a crate and run its tests.
    3. Review a diff  Summarize or review current changes.
  › 4. Refactor       Tighten structure and remove dead code.

  option 4/5 | tab to add notes | enter to submit answer | esc to interrupt
"""

# After an answer: the prompt is in the conversation above Codex's input box, which is the last thing on screen
ANSWERED = """  Would you like to run the following command?

✔ You approved codex to run touch notes.txt this time

• Questions 1/1 answered
  • Which colour do you prefer?
    answer: Green

› Ask Codex to do anything

  GPT-6.2-Sol high · /tmp/proj · Fix the bug
  ← for agents · ? for shortcuts
"""

# Codex quoting a prompt in its reply is not a prompt
QUOTED = """• It asked:
  Would you like to run the following command?
  1. Yes, proceed (y)
  2. No, and tell Codex what to do differently (esc)
  Press enter to confirm or esc to cancel

› Ask Codex to do anything

  GPT-6.2-Sol high · /tmp/proj · Fix the bug
"""


def picks(q):
    return [not r.unavailable for r in q.rows]


def test_a_command_approval_in_a_narrow_window():
    q = parse_codex_question(COMMAND)
    assert (q.agent, q.kind, q.cursor) == ("codex", "command", 0)
    assert q.title == "Would you like to run the following command?" and q.prompt == "$ touch notes.txt"
    assert "▸ Running touch notes.txt" not in q.context      # the progress line above belongs to the conversation
    assert [r.title for r in q.rows] == [
        "1. Yes, proceed (y)",
        "2. Yes, and don't ask again for commands that start with `touch notes.txt` (p)",   # its wrapped "(p)" too
        "3. No, and tell Codex what to do differently (esc)"]
    assert picks(q) == [True, False, True]                    # one-time only: "don't ask again" stays in its window
    assert "from now on" in q.rows[1].unavailable and answerable("codex", q)


def test_the_existing_command_fixture_still_reads():
    q = parse_codex_question(CODEX_APPROVAL)
    assert q.kind == "command" and q.rows[0].label == "Yes, proceed (y)" and picks(q) == [True, False, True]


def test_a_file_change_approval():
    q = parse_codex_question(EDITS)
    assert q.kind == "edits" and q.context[1:] == ["Description: Apply proposed file edits",
                                                   "Destination: /tmp/proj/notes.txt"]
    assert picks(q) == [True, False, True]


def test_a_network_approval():
    q = parse_codex_question(NETWORK)
    assert q.kind == "network" and picks(q) == [True, False, False, True]


def test_choices_are_known_by_label_not_by_row():
    swapped = COMMAND.replace("1. Yes, proceed (y)", "1. Yes, and don't ask again for this command in this session (a)")
    q = parse_codex_question(swapped)
    assert picks(q) == [False, False, True]
    renamed = COMMAND.replace("3. No, and tell Codex what to do differently (esc)", "3. Maybe later (m)")
    assert picks(parse_codex_question(renamed)) == [True, False, False]


def test_a_permissions_prompt_is_recognised_but_left_to_its_window():
    q = parse_codex_question(PERMISSIONS)
    assert q.kind == "permissions" and picks(q) == [False] * 4 and not answerable("codex", q)
    assert q.note


def test_unfamiliar_keys_are_left_to_its_window():
    q = parse_codex_question(COMMAND.replace("Press enter to confirm", "Press space to confirm"))
    assert q.kind == "command" and not answerable("codex", q)


def test_a_question_with_options():
    q = parse_codex_question(QUESTION)
    assert (q.kind, q.cursor) == ("question", 0)
    assert q.context == ["Question 1/1", "Which colour do you prefer?"]      # not the prompt above it
    assert [(r.label, r.detail) for r in q.rows] == [
        ("Red (Recommended)", ["Select red."]), ("Green", ["Select green."]), ("Blue", ["Select blue."]),
        ("None of the above", ["Optionally, add details in notes (tab)"])]
    assert picks(q) == [True, True, True, False]              # its Enter opens a notes field
    assert not any(r.takes_text for r in q.rows)


def test_the_fingerprint_ignores_the_cursor_the_count_and_the_countdown():
    q = parse_codex_question(QUESTION)
    moved = QUESTION.replace("  › 1. Red", "    1. Red").replace("    3. Blue", "  › 3. Blue")
    assert parse_codex_question(moved).cursor == 2 and parse_codex_question(moved).fingerprint == q.fingerprint
    ticking = QUESTION.replace("(1 unanswered)", "(1 unanswered) · auto-resolves in 0m 59s")
    assert parse_codex_question(ticking).fingerprint == q.fingerprint
    other = QUESTION.replace("Which colour", "Which shape")
    assert parse_codex_question(other).fingerprint != q.fingerprint
    assert parse_codex_question(COMMAND.replace("notes.txt", "other.txt")).fingerprint \
        != parse_codex_question(COMMAND).fingerprint


def test_a_wrapped_question_footer():
    wrapped = QUESTION.replace("  tab to add notes | enter to submit answer | esc to interrupt",
                               "  tab to add notes | enter to submit answer |\n  esc to interrupt")
    assert picks(parse_codex_question(wrapped)) == [True, True, True, False]


@pytest.mark.parametrize("screen, why", [(TWO_QUESTIONS, "several questions"), (TYPED, "typed answer"),
                                         (NOTES_OPEN, "more than"), (HIDDEN, "aren't all visible")])
def test_questions_terminall_leaves_to_its_window(screen, why):
    q = parse_codex_question(screen)
    assert q.kind == "question" and not answerable("codex", q) and why in q.note


def test_an_unknown_codex_menu_still_counts_as_a_prompt():
    unknown = COMMAND.replace("Would you like to run the following command?", "Allow this tool to continue?")
    q = parse_codex_question(unknown)
    assert q.kind == "" and q.rows and not answerable("codex", q) and "doesn't know" in q.note


@pytest.mark.parametrize("screen", [ANSWERED, QUOTED, CODEX_IDLE, "", "just some text\n"])
def test_no_prompt(screen):
    assert parse_codex_question(screen) is None


def test_each_agent_has_its_parser():
    assert parse_for("claude", PERMISSION).fingerprint == parse_question(PERMISSION).fingerprint
    assert parse_for("claude", PERMISSION).agent == "claude" and answerable("claude", parse_for("claude", PERMISSION))
    assert parse_for("codex", COMMAND).agent == "codex"
    assert not answerable("codex", parse_question(COMMAND))   # read by Claude's parser: never picked in Codex
