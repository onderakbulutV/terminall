// Synthetic Codex screens for tests, shaped like Codex 0.174.0's prompts in an 80-column terminal.

/** A command approval. */
export const CODEX_APPROVAL = [
  "› Run the request and reply with the status code.",
  "",
  "• Running curl -sI https://example.com",
  "",
  "  Would you like to run the following command?",
  "",
  "  Environment: local",
  "",
  "  Reason: Do you want to allow curl to reach example.com?",
  "",
  "  $ curl -sI https://example.com",
  "",
  "› 1. Yes, proceed (y)",
  "  2. Yes, and don't ask again for commands that start with `curl -sI https://example.com` (p)",
  "  3. No, and tell Codex what to do differently (esc)",
  "",
  "  Press enter to confirm or esc to cancel",
  "",
].join("\n");

/** Codex at its input box, a numbered list in its last reply. */
export const CODEX_IDLE = [
  "• Here is the plan:",
  "  1. Read the file",
  "  2. Fix it",
  "",
  "› Ask Codex to do anything",
  "",
  "  GPT-6.2-Sol high · /tmp/proj · Fix the bug",
  "  ← for agents · ? for shortcuts",
  "",
].join("\n");

/** A narrow window: a progress line above the title, and the second choice wraps. */
export const COMMAND = [
  "› Run the tests in the scratch folder.",
  "",
  "• I’ll run the command as written.",
  "",
  "    ▸ Running touch notes.txt",
  "",
  "  Would you like to run the following command?",
  "",
  "  Environment: local",
  "",
  "  Reason: Allow `touch notes.txt` to write in the read-only workspace?",
  "",
  "  $ touch notes.txt",
  "",
  "",
  "› 1. Yes, proceed (y)",
  "  2. Yes, and don't ask again for commands that start with `touch notes.txt`",
  "     (p)",
  "  3. No, and tell Codex what to do differently (esc)",
  "",
  "  Press enter to confirm or esc to cancel",
  "",
].join("\n");

/** A file-change approval. */
export const EDITS = [
  "• I’ll add the note.",
  "",
  "  Would you like to make the following edits?",
  "",
  "  Description: Apply proposed file edits",
  "  Destination: /tmp/proj/notes.txt",
  "",
  "› 1. Yes, proceed (y)",
  "  2. Yes, and don't ask again for these files (a)",
  "  3. No, and tell Codex what to do differently (esc)",
  "",
  "  Press enter to confirm or esc to cancel",
  "",
].join("\n");

/** A network approval. */
export const NETWORK = [
  "• Checking the site.",
  "",
  "  Do you want to approve network access to \"example.com\"?",
  "",
  "  Reason: network request blocked",
  "",
  "",
  "",
  "› 1. Yes, just this once (y)",
  "  2. Yes, and allow this host for this conversation (a)",
  "  3. Yes, and allow this host in the future (p)",
  "  4. No, and tell Codex what to do differently (esc)",
  "",
  "  Press enter to confirm or esc to cancel",
  "",
].join("\n");

/** A permissions prompt (left to its window). */
export const PERMISSIONS = [
  "• I need more access.",
  "",
  "  Would you like to grant these permissions?",
  "",
  "  Reason: need workspace access",
  "",
  "  Permission rule: network; read `/tmp/readme.txt`",
  "",
  "",
  "› 1. Yes, grant these permissions for this turn (y)",
  "  2. Yes, grant for this turn with strict auto review (r)",
  "  3. Yes, grant these permissions for this session (a)",
  "  4. No, continue without permissions (d)",
  "",
  "  Press enter to confirm or esc to cancel",
  "",
].join("\n");

/** A single question with options. */
export const QUESTION = [
  "› Ask me which colour I prefer.",
  "  Use your question tool.",
  "",
  "",
  "  Question 1/1 (1 unanswered)",
  "  Which colour do you prefer?",
  "",
  "  › 1. Red (Recommended)  Select red.",
  "    2. Green              Select green.",
  "    3. Blue               Select blue.",
  "    4. None of the above  Optionally, add details in notes (tab)",
  "",
  "  tab to add notes | enter to submit answer | esc to interrupt",
  "",
].join("\n");

/** A form with two questions. */
export const TWO_QUESTIONS = [
  "› Plan the release.",
  "",
  "  Question 1/2 (2 unanswered)",
  "  Choose an option.",
  "",
  "  › 1. Option 1  First choice.",
  "    2. Option 2  Second choice.",
  "",
  "  tab to add notes | enter to submit answer | ←/→ to navigate questions | esc to interrupt",
  "",
].join("\n");

/** A question that asks for a typed answer. */
export const TYPED = [
  "› Plan the release.",
  "",
  "  Question 1/1 (1 unanswered)",
  "  Share details.",
  "",
  "  › Type your answer (optional)",
  "",
  "",
  "",
  "  enter to submit answer | esc to interrupt",
  "",
].join("\n");

/** A question with its notes field open. */
export const NOTES_OPEN = [
  "› Ask me which colour I prefer.",
  "  Use your question tool.",
  "",
  "",
  "  Question 1/1 (1 unanswered)",
  "  Which colour do you prefer?",
  "",
  "  › 1. Red (Recommended)  Select red.",
  "    2. Green              Select green.",
  "    3. Blue               Select blue.",
  "    4. None of the above  Optionally, add details in notes (tab)",
  "",
  "  › Add notes",
  "",
  "",
  "  tab or esc to clear notes | enter to submit answer",
  "",
].join("\n");

/** A question whose first option scrolled out of view. */
export const HIDDEN = [
  "› Plan the release.",
  "",
  "  Question 1/1 (1 unanswered)",
  "  What would you like to do next?",
  "",
  "    2. Run tests      Pick a crate and run its tests.",
  "    3. Review a diff  Summarize or review current changes.",
  "  › 4. Refactor       Tighten structure and remove dead code.",
  "",
  "  option 4/5 | tab to add notes | enter to submit answer | esc to interrupt",
  "",
].join("\n");

/** After an answer: the prompt is in the conversation above Codex's input box. */
export const ANSWERED = [
  "  Would you like to run the following command?",
  "",
  "✔ You approved codex to run touch notes.txt this time",
  "",
  "• Questions 1/1 answered",
  "  • Which colour do you prefer?",
  "    answer: Green",
  "",
  "› Ask Codex to do anything",
  "",
  "  GPT-6.2-Sol high · /tmp/proj · Fix the bug",
  "  ← for agents · ? for shortcuts",
  "",
].join("\n");

/** Codex quoting a prompt in its reply is not a prompt. */
export const QUOTED = [
  "• It asked:",
  "  Would you like to run the following command?",
  "  1. Yes, proceed (y)",
  "  2. No, and tell Codex what to do differently (esc)",
  "  Press enter to confirm or esc to cancel",
  "",
  "› Ask Codex to do anything",
  "",
  "  GPT-6.2-Sol high · /tmp/proj · Fix the bug",
  "",
].join("\n");
