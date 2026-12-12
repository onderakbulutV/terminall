// Synthetic screens shaped like real Claude Code and Codex prompts (from the Python tests).

export const PERMISSION = `⏺ Bash(touch /tmp/project/hello.txt)
  ⎿  Waiting…

────────────────────────────────────────────────────────────────────────────────
 Bash command
 Create empty hello.txt file
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 │ touch /tmp/project/hello.txt
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to
      /tmp/project from this project
   3. No

 Esc to cancel · Tab to amend
───────────────────────────────────────────────────────── make-hello-file ─
`;

export const ASK = `❯ Ask me which colour I prefer
  and nothing else.

────────────────────────────────────────────────────────────────────────────────
 ☐ Colour

Which colour do you prefer?

❯ 1. Red
     The colour red
  2. Green
     The colour green
  3. Type something.
────────────────────────────────────────────────────────────────────────────────
  4. Chat about this

Enter to select · ↑/↓ to navigate · Esc to cancel
`;

export const MULTI = `────────────────────────────────────────────────────────────────────────────────
←  ☒ Fruit  ☐ Toppings  ✔ Submit  →

Which toppings?

❯ 1. [✔] Honey
         Honey topping
  2. [ ] Nuts
         Nuts topping
  3. [ ] Type something
     Submit
────────────────────────────────────────────────────────────────────────────────
  4. Chat about this

Enter to select · Tab/Arrow keys to navigate · Esc to cancel
`;

export const PLAN = `⏺ Updated plan
  ⎿  /plan to preview

────────────────────────────────────────────────────────────────────────────────
 Ready to code?

 Here is Claude's plan:
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 1. Append the line to notes.txt.
 2. Check the file ends with it.
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌

────────────────────────────────────────────────────────────────────────────────
 Claude has written up a plan and is ready to execute. Would you like to
 proceed?

   1. Yes, and use auto mode
 ❯ 2. Yes, manually approve edits
   3. Tell Claude what to change
      shift+tab to approve with this feedback

 ctrl+g to edit in Vim · plan.md
`;

export const OLD_MENU_ABOVE_INPUT = ` Do you want to proceed?
 ❯ 1. Yes
   2. No

⏺ Done.

────────────────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────────────────
  ⏵⏵ auto mode on (shift+tab to cycle)
`;

export const CODEX_APPROVAL = `› Run the request and reply with the status code.

• Running curl -sI https://example.com

  Would you like to run the following command?

  Environment: local

  Reason: Do you want to allow curl to reach example.com?

  $ curl -sI https://example.com

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with \`curl -sI https://example.com\` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`;

export const CODEX_IDLE = `• Here is the plan:
  1. Read the file
  2. Fix it

› Ask Codex to do anything

  GPT-6.2-Sol high · /tmp/proj · Fix the bug
  ← for agents · ? for shortcuts
`;

export const TRUST = ` Quick safety check: Is this a project you created or one you trust?

 ❯ No, exit
   Yes, I trust this folder

 Enter to confirm · Esc to cancel
`;
