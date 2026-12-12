# terminALL

[![tests](https://github.com/onderakbulutV/terminall/actions/workflows/tests.yml/badge.svg)](https://github.com/onderakbulutV/terminall/actions/workflows/tests.yml)
[![latest release](https://img.shields.io/github/v/release/onderakbulutV/terminall)](https://github.com/onderakbulutV/terminall/releases)
[![license: MIT](https://img.shields.io/github/license/onderakbulutV/terminall)](LICENSE)
[![website: terminall.io](https://img.shields.io/badge/website-terminall.io-6e40c9)](https://terminall.io)

terminALL is an open-source macOS app to orchestrate your AI coding agents, or build your own. Monitor every agent session and terminal in one window and see which one needs you, review each prompt before it is sent to a session, and define your own agents (their instructions, sub-agents, done-when checks and limits) that plan, build and test a feature through your own sessions. It works with Claude Code and Codex in Terminal.app today.

**Website:** [terminall.io](https://terminall.io), with a short tour, the install command and the [changelog](https://terminall.io/changelog/).

![The terminALL window showing Claude Code and Codex sessions, a terminal, session details, edited files, the live feed and recent commits](docs/window.png)

<sub>The desktop window (`terminall --app`), on made-up data from `--demo`. ▶ [Watch a 30-second clip](docs/demo.gif): the sessions, Needs attention, and one request drafted into task cards for two projects.</sub>

**Try the demo** on made-up sessions, without touching your own: clone the repository and run `./terminall --app --demo` (see [Quick start](#quick-start)). terminALL runs on macOS and works with the Claude Code and Codex sessions and the plain terminals open in **Terminal.app**.

## What you can do with it

**See which session needs you.** Every Claude Code and Codex session and every terminal is one row, grouped by project, with its status, what it is doing and how full its context is. **Needs attention** (`n` in the window) keeps only the sessions waiting for an answer or possibly stuck, a macOS notification tells you when one starts waiting, and `q` answers a supported question or permission prompt without leaving terminALL.

**Inspect replies and git changes.** `y` opens a session's replies with Markdown formatting (in the window, with a reply field under them) and `d` shows the uncommitted changes and the files that session edited. In the window, `l` is a searchable timeline of prompts, replies, tool calls and errors, and **Compare** (`c`) puts two sessions side by side.

**Review cross-project task cards before they go out.** In the window, **General Agent Chat** (off by default) turns one request that covers several projects into a task card per project, each with its destination session and the exact outgoing prompt. Nothing is typed into a session and no background run starts until you approve a card, and a chain of steps ("Codex reviews, then Claude implements") hands each answer to the next step only as far as you approved it.

**Orchestrate a feature with agents.** In General Agent Chat's **Agents** tab, give an agent a goal and success criteria, and its supervisor works towards them round by round, giving one task at a time to your sessions and reading each answer before it decides the next step. The built-in **product manager** has a Codex session write and revise a plan, writes each build step from it, and has up to two Claude Code sessions build, test and commit the feature on its own branch. You approve each step, unless you created the agent to run on its own within its projects, workers and rounds. See [General Agent Chat](#general-agent-chat-in-the-window-off-by-default) and [Agents](#agents).

**Build your own agents.** An agent type is defined once and used for any number of agents: its instructions (its supervisor's own prompt), up to four sub-agents, each a Claude Code or Codex session with its own job that can be told not to change files or keep its answer as the plan, the checks that mean it is done, and its limits. Start from the product manager, or write your own reviewer, fixer or release agent. See [Agents](#agents).

## Quick start

You need a Mac with **Terminal.app**, Python 3.11 or later (`python3 --version`) and `git`. Then, in Terminal:

```sh
git clone https://github.com/onderakbulutV/terminall.git
cd terminall
./terminall --app --demo
```

The first run creates a virtualenv inside the clone (`.venv`) and installs Textual and pywebview into it, which takes a minute; later runs start at once. Nothing is installed globally.

This runs the current code on `main`; the latest release is [v1.2.0](https://github.com/onderakbulutV/terminall/releases/tag/v1.2.0).

**The demo uses sample data.** It shows made-up sessions, terminals and commits, doesn't read your own sessions or repositories, and sends nothing to a real terminal. Settings you change are forgotten when the window closes. Things to try:

- `n` for **Needs attention**, `y` for a session's replies, `d` for its git changes and `l` for the timeline.
- `g` for General Agent Chat, which the demo turns on with the built-in splitter. Draft "In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends." to see the task cards and their destinations. Two demo sessions answer, so the chain can run to the end once the demo's Codex session has finished its test run, about half a minute after the start (until then its step is blocked because the session is working).

Prefer the terminal? `./terminall --demo` opens the same dashboard inside Terminal (`Ctrl+C` quits).

**On your own sessions,** run `./terminall --app` for the window or `./terminall` for the terminal dashboard. The first time terminALL reads a tab or sends a message, macOS asks whether it may control Terminal (Automation): allow it. The launcher app also needs access to the folders your repositories are in (see [Open it like an app](#open-it-like-an-app)). Drafting task cards with your own Claude Code or Codex plan, or an Anthropic API key, is set up in Settings › Agent (see [General Agent Chat](#general-agent-chat-in-the-window-off-by-default)). For a `terminall` command on your PATH, see [Install](#install).

## Good to know

- **Monitoring is local.** It reads the local files under `~/.claude` (and `~/.codex`) and never writes to them, and watching your sessions makes no API calls, so it doesn't affect your plan or usage.
- **Drafting is optional.** General Agent Chat is off by default. When you turn it on, it drafts prompts with your own Claude Code or Codex plan, or with your own Anthropic API key (see [General Agent Chat](#general-agent-chat-in-the-window-off-by-default)).
- **Sending and approvals.** Confirm messages and question answers in the dashboard, or approve an Agent card to send it. The exceptions are the ones you choose: a chain approved to run automatically, and an agent in auto mode, which approves its steps within the projects, workers and rounds you gave it and allows what its background runs ask. For background runs, the agent's permission settings determine which commands and file changes prompt for approval.
- **Try it without your data.** `terminall --demo` (or `terminall --app --demo` for the window) shows made-up sessions and sends nothing to a real terminal.
- **macOS asks for two permissions.** Automation, to control Terminal (read tabs, send messages), and, for the app, access to the folders your repositories are in. See [Open it like an app](#open-it-like-an-app).
- **$ values estimate API-equivalent usage.** Use them to compare sessions. Your actual charges depend on your plan and billing arrangement.

terminALL is an independent project. It is not affiliated with, endorsed by or supported by Anthropic or OpenAI. "Claude" and "Claude Code" are Anthropic's names, and "Codex" is OpenAI's name, for their own products; they are used here only to say what this tool works with.

See [Privacy and local data](#privacy-and-local-data) for what leaves your Mac and what to review before sharing a report.

## Get involved

- **Questions, ideas and how you use it:** [Discussions](https://github.com/onderakbulutV/terminall/discussions).
- **Something doesn't work, or a feature you need:** [open an issue](https://github.com/onderakbulutV/terminall/issues/new/choose) with the bug report, feature request or accessibility barrier form ([ACCESSIBILITY.md](ACCESSIBILITY.md) lists what is supported and the known barriers). Take screenshots and recordings with `--demo`, and remove private details from any output you paste.
- **Fixes, tests and documentation:** see [CONTRIBUTING.md](CONTRIBUTING.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **A security problem:** don't open an issue; [report it privately](https://github.com/onderakbulutV/terminall/security/advisories/new), as the [security policy](SECURITY.md) describes.

## Requirements

- macOS with **Terminal.app**. Sending messages, creating windows and reading screens only work there.
- Python 3.11 or later, and [Textual](https://textual.textualize.io/) (installed for you by either way below).
- `git`, for the commit and diff panels.
- For the desktop window: [pywebview](https://pywebview.flowrl.com/) (installed with the requirements, or with `terminall[app]`).
- Optional, for General Agent Chat with your plan and for background runs: the [Claude Code](https://docs.anthropic.com/en/docs/claude-code) (`claude`) and/or [Codex](https://github.com/openai/codex) (`codex`) command line tools, signed in.

## Install

With [pipx](https://pipx.pypa.io/) (`brew install pipx`), which puts a `terminall` command on your PATH in its own environment:

```sh
pipx install git+https://github.com/onderakbulutV/terminall.git
terminall
```

Update later with `pipx upgrade terminall`.

Or run it from a clone, without installing anything globally. The launcher creates a virtualenv on first run, and installs the requirements again whenever an update changed `requirements.txt` (also on `/restart`):

```sh
git clone https://github.com/onderakbulutV/terminall.git
cd terminall
./terminall
```

Add `alias terminall='/path/to/terminall/terminall'` to `~/.zshrc` to start a clone from anywhere.

`terminall` on its own is the dashboard inside your terminal:

![The terminal dashboard showing Claude Code and Codex sessions, terminals, edited files, the live feed and recent commits](docs/screenshot.svg)

### Desktop window (preview)

terminALL is getting its own window, so it no longer needs to run inside a terminal. It shows the same panels and uses the same two-step sending:

```sh
./terminall --app            # from a clone (pywebview is installed with the other requirements)
terminall --app              # with pipx: pipx install 'terminall[app] @ git+https://github.com/onderakbulutV/terminall.git'
./terminall --app --demo     # try it on made-up sessions
```

`y` opens the selected session's replies, with Markdown formatting, `q` answers the question a session is asking, and `d` opens the git changes. Text in the window can be selected and copied with ⌘C.

The replies view has a reply field docked under the history. It always sends to the session whose replies are open, even if another row gets selected meanwhile, with the same two steps as the message field: ⌘Enter (or the button) types the text into the session's input box, and ⌘Enter on the empty field submits it. The answer then appears in the view. Tab moves between the history and the field. `y` typed in the field is just a letter; in the history it closes the view, as does Esc. **Info** says where the text goes and how it is checked. Line breaks become spaces, because the text is typed as one line. Unsent text is kept for each session until the window closes, and text that couldn't be sent comes back to the field.

**Find and inspect work** (in the window):

- **Command palette** (⌘K, or ⌕ Search in the header): type a few letters of a project, a Claude or Codex session, a terminal or an action, then Enter. Projects jump to their first row; closed sessions are shown when you pick one. Actions that act on a window (`/focus`, `/interrupt`, `/close`, `/create`) are put in the command field, so Enter, and `/close`'s confirmation, work as always.
- **Needs attention** (`n`, or the ◆ button with its count): only the sessions waiting for an answer or possibly stuck. A row with a send waiting for its second Enter stays in the list, and the message field says which row the text is waiting for.
- **Session timeline** (`l`): prompts, replies, tool activity and errors of the selected row, or of every session (Tab), within the history window (`--hours`, 24 by default), newest first. Each entry shows its time, provider, session, project and status; Enter opens it to show the full command or prompt and, for a failed tool, the end of its output. Search matches every word you type (folders of recorded shell commands too); `is:error`, `is:prompt`, `is:reply`, `is:tool` and `is:terminal` narrow it to one kind, and `is:failed-command` keeps the shell commands that exited with a nonzero status. Terminals show what terminALL saw since it started (commands starting and finishing, what it sent; status changes and sends are kept the same way), or, in a zsh that records its commands, each command once with its folder, duration and exit status (see [Shell history](#shell-history-zsh-off-by-default)). A session without history says why — for example a Codex window whose thread couldn't be told apart from another one in the same folder.

Open **Settings** with ⌘, (or the ⚙ button) to:

- **Layout:** edit the panels right on the dashboard. Drop a panel on the middle of another to swap them, or on one of its edges to split its space; a preview shows the result before you let go. Drag a corner to resize, hide panels and add them back (into free space, or by splitting the largest panel), or reset to the default
- **Columns:** turn table columns off
- **Appearance:** pick a theme (dark, dimmed or light), an accent colour, the text size and the data font
- **Tags:** give each session a role, such as `release`, `developer` or `reviewer`, so you can tell your agents apart at a glance. Create, rename and delete tags at the top; below, every open session and terminal (closed sessions too, if you like) has a toggle per tag: click one to put that tag on it, and again to take it off. Each click is saved right away. Renaming a tag renames it everywhere; deleting it (after a confirmation that says how many sessions have it) takes it off all of them
- **Notifications:** choose which events notify you, the shortest turn that counts as "finished" and the sound (pick one to hear it), and send a test notification
- **Alerts:** when a session counts as stuck, the context usage that turns yellow and red, and the context window size

These are saved to `~/.config/terminall/desktop.json`. A broken or hand-edited file can't break the window: anything invalid falls back to the default. With `--demo`, changes last only until the window closes.

Notifications and Alerts start from your [config file](#settings). Only the values you change in the window are saved, and they apply to the window only; the terminal dashboard keeps reading `config.toml`. Setting a value back, or clicking "Use config.toml's values", forgets the change, so later edits to `config.toml` reach it again. `--no-notify` turns notifications off for that run, whatever the window says.

**Save and reuse work** (in the window):

- **Library** (`s`): named prompts for Claude Code and Codex sessions and commands for terminals, with parameters written `{{name}}` or `{{name:default}}`. Search it, fill in the parameters and check the preview — exactly the line that goes out — then put it in the message field, where the usual two Enters send it. A prompt can only be put in the field for a Claude Code or Codex row and a command only for a terminal row, and the field won't send it to a different row than the one it was prepared for, so a prompt isn't run by a shell. It also holds **chain templates** for General Agent Chat: ordered steps, each for Codex, Claude or either, each getting the previous step's answer — "Codex reviews → Claude implements → Codex verifies" is one of the examples. Choose a project and the template makes fresh, unapproved task cards there; a template keeps only its steps, never approvals, sessions or answers. A few examples are there to start with; add, edit, duplicate and delete entries in the view. Kept in `~/.config/terminall/library.json`.
- **Project presets** (`p`): the windows a piece of work needs — folders, and whether each runs Claude Code, Codex or a shell — plus, optionally, the dashboard layout. Save what is open as a preset, and opening it later shows first what will happen to each window: reuse the matching session or terminal that is already open, open a new one, or skip a folder that is gone. Each window then opens on its own, and a failure is reported for that window without stopping the others. Kept in `~/.config/terminall/presets.json`.
- **Create worktree and open session** (in the command palette, ⌘K): a second checkout of the selected row's Git repository, on a new branch, with a terminal, Claude Code or Codex opened in it — for working on two things in one repository at once. The form shows the checkout it starts from and the commit it starts at (the checkout's current commit, fixed when the form opens), and suggests a branch name and a new folder next to the checkout; change either before you confirm. Selecting another row while the form is open doesn't change what it creates. terminALL runs `git worktree add -b <branch> <folder> <commit>`, then opens the session there and selects its row. The checkout you start from keeps its branch and uncommitted changes. An existing branch or folder, or a folder inside another checkout, is refused before Git runs. If the session doesn't open, the form says **Worktree created** and can open that same folder again; it never makes a second checkout. If Git stops part way (it gets two minutes), the form says what it found and leaves everything in place for you to check with `git worktree list`. terminALL doesn't remove worktrees: use `git worktree remove` when you're done.
- **Compare** (`c`): two sessions side by side, their latest replies or their git changes (click a file to see its diff in that column).
- **Session tags:** a session's tags show as coloured chips in the Sessions table's **Tags** column, next to its name (the column appears once a row has a tag), and in Details. Choose them in **Settings › Tags**; the Details panel's **Edit tags** button and "Tags of the selected row" in the command palette (⌘K) open that page with the row in view. Each tag keeps its colour when it is renamed. A Claude Code session keeps its tags by its session id, also once it is closed; a Codex thread keeps them by its thread id, also when it is opened again with `codex resume`; a Codex window whose thread terminALL can't tell for sure keeps them until it exits, and hands them to its thread once it can. A terminal's tags belong to its shell: a new shell in the same tab starts without them. Kept in `~/.config/terminall/session-tags.json`; a shell whose start time can't be read keeps its tags until terminALL closes.

With `--demo`, all of these work but nothing is saved, presets open nothing, and creating a worktree only shows what would happen.

### General Agent Chat (in the window, off by default)

Write one request that covers several projects — "Add a command palette to terminall and improve draft search in docs-site" — and terminALL drafts a separate coding prompt for each project, proposes the live Claude Code or Codex session to send it to, and waits for you:

- **Review.** Each project gets a card with its folder, provider, target session and the exact outgoing prompt, in editable sections: Goal, Requested changes, Constraints and Acceptance criteria, with the drafter's assumptions listed. When the project or the session isn't clear (two sessions in one project, a name that matches no open project, nothing open there), the card asks you to choose or says what is needed.
- **Approve.** Approving a card binds its exact text to its exact session; editing either takes the approval back. Approve one card and leave the others pending, or approve all ready cards at once. Drafting and editing never type anything anywhere.
- **Send.** An approved card goes through the same two steps as a message typed by hand, one card at a time. Right before typing, and again before the Enter that submits it, terminALL checks that the session is still the approved one (process, window, provider, repository), that its agent owns the terminal, and that no menu or permission question is open. If anything is off, the card is **blocked** and nothing is typed; it never reroutes a card or answers a session's question. If the session's input box already holds text, such as a draft or a message you typed from terminALL that is still waiting for its second Enter, terminALL clears it without submitting it and sends the card alone. Only if the draft is longer than 10 lines, or the box can't be confirmed empty afterwards, is the card blocked. A suggestion Claude Code shows after a turn can't be deleted; typing replaces it, and the Enter is sent only if the input line begins with the card's text. A card is **delivered** only once the session's own record shows exactly that prompt; otherwise it is **delivery uncertain**, and a retry needs your explicit go-ahead. Each card links to its session's timeline and shows the session's progress since it was sent.

**Chains.** A request can ask for steps in order, where one session's answer feeds the next: "have Codex write a report of improvements and new features for terminall, then have Claude implement it", or "use Codex for the plan, then Claude". The drafter writes one card per step and marks which agent each step is for; terminALL routes each card to a session of that agent.

- **Approve the chain first.** The first step's card lists every step and the session it goes to, with two choices. **Approve chain**: each step's prompt still needs its own approval, the first one included. **Approve all and run automatically**: the first step is sent at once, and each later step is sent as soon as the one before it has answered, without asking again. Choosing another session for a step takes the chain's approval back.
- **The answer is attached as it is.** A later step waits until the earlier session has finished its turn. terminALL then takes that session's answer from its own record (the text after the step's prompt, up to the next prompt) and attaches it to the next card, flattened to one line and shown in full on the card. Answers over 12,000 characters are cut, and the card says how much is missing. The answer goes only to the next session, never to whoever drafts. A turn that was interrupted (Esc in Claude Code, an aborted turn in Codex) hands nothing on; the card says so.
- **Approvals wait while a chain runs.** From the moment a chain's step is sent until its answer has been handed to the next step, or its last turn is over, every approval button in General Agent Chat is disabled (approve, approve again, retry, the chain approvals, approve all) and the chat says which step is running. Allow, Deny and Stop on a background run still work. Once the chain finishes or needs you — the next step waits for your approval, a step is blocked or fails, a session closes or a turn is interrupted — the buttons work again as before.
- **Every send is still checked.** An automatic step goes through the same checks as any card. If its session is busy or asking something, the step is blocked and the chain waits for you. Text in its input box is cleared first, as for any card. A step that becomes ready for your approval is announced in the window and with a macOS notification.
- **Ongoing and Completed.** Chains are listed under two tabs, each chain as one line (its first step's goal, the projects and agents in order, and where it stands) that opens to show its step cards and approvals; every chain starts closed, and the window opens on **Ongoing**. Cards on their own stay below, whatever the tab. A chain is **completed** only once every step was delivered and the last step's session has finished its turn with an answer (the same evidence a later step waits for); until then — drafted, waiting for approval, sending, waiting for an answer, blocked, failed, interrupted, delivery uncertain, or a last turn still running — it is **ongoing**. Completion is kept with the chain, so it stays completed after a restart or once the session closes; a chain whose earlier steps are no longer kept isn't called completed unless it already was.
- **Clearing the list.** A card on its own can be removed once it is no longer on its way, sent ones included. A chain is removed as a whole with **Remove chain** on its line (click twice to confirm) once none of its steps is being sent or running in the background. Only the list changes: what was sent stays in its session.
- "Report only, don't change files" in a step is an instruction to that session, not something terminALL enforces.

![A task card running in the background: Claude asks to run npm test, with Allow and Deny, and what the run did so far](docs/agent-background.png)

**Background runs (no window).** When no Claude Code or Codex session is open in a card's project, the card goes to a run in the background instead; you can also pick one for any card in its Session field ("Claude · in the background (no window)", or Codex). Nothing starts until you approve the card. Then terminALL starts the agent itself in the project folder (`claude -p` with stream-json, or `codex app-server`), with your plan and without opening a Terminal window, and the run ends by itself when its turn is over.

- **You see it in terminALL.** The card shows what the run does and writes as it goes, and its final answer when it is done; the header counts runs and those waiting for you. A run's answer feeds the next step of a chain like a session's does.
- **You decide what it may do.** Actions the agent already has permission to take can run without a separate prompt. When the agent asks for permission, the card shows the command or change with **Allow** and **Deny**, and terminALL sends a macOS notification. Claude Code uses your permission settings. Codex uses the `untrusted` approval policy in a `workspace-write` sandbox. Questions it would ask you in a dialog are asked in its answer instead.
- **Stop it any time** with **Stop the run**: the agent ends with everything it started, background tasks included. Closing or restarting terminALL stops every run too, and if terminALL itself is killed or crashes, a small watchdog per run ends it within seconds, so nothing works on unseen. A run that was going when terminALL stopped comes back as a card to check and **Retry**, never started again on its own.
- **One run per project at a time.** A second run for the same folder waits (its card is blocked until the first has finished), since two would edit the same files and switch branches under each other. While it works, Claude's own session is listed in the sessions table without a terminal; nothing is ever typed into it.

**Across restarts.** Task cards are kept in `~/.config/terminall/agent-inbox.json`, written after every change and before anything is typed. After a restart, drafts come back for review with their approvals taken back; a card that was being sent when terminALL stopped comes back as **delivery uncertain** until its session's record shows the prompt; a chain approved to run automatically continues only step by step. Nothing is sent because terminALL restarted. A file that can't be read is kept as `agent-inbox.json.broken` and the window says so. The demo keeps nothing.

#### Agents

![The Agents tab: the agents in a sidebar, and a product manager agent with its progress, its conversation, and the step waiting for approval in the dock under it](docs/agents.png)

The **Agents** tab of General Agent Chat holds agents: something you want done, worked on step by step through your sessions. It is laid out like a Mac app with a sidebar: the agents on the left (each with a coloured dot, its name and a one-line state; those waiting for you, for a step to approve, a question or a background run asking to run something, carry a badge), **+** for a new agent at the top and **Agent types** at the bottom; the rest of the window shows what you chose. You start one the way you write a message: write what you want ("In mobile-app, retry a request that got a 429 once, after its Retry-After time"), and check three settings under it: its **Type**, its **Project** (the one your text names, or the one you choose) and **Auto mode**. One line then says what will start: a name taken from your text, the project, its sub-agents or workers and how many steps it may take. **Customize** holds the rest: the name, the sub-agents or workers, the checks under **Done when**, optional limits, the number of steps, its instructions and, for a product manager, the branch it delivers on. Then **Start** (⌘Enter). An agent is ready at once; **Fill in with AI** (under Customize) has the supervisor read your text and fill in or add to the checks, limits and name, without overwriting what you set yourself, and says if your text changed since. Only that text and the names of the open projects are sent for it. **Auto mode** is off unless you turn it on; it is never set from your text.

Every agent has its own **instructions**, the prompt that says who it is ("You are a product manager. Your responsibilities are: …"). Each starts from its type's; change them for that agent under **Customize** › **Instructions** (**Use the default** brings the type's back). How its sub-agents work is always added, whatever you write there.

- **Agent types.** An agent is of an agent type, defined once and used for any number of agents, the way agent frameworks define an agent: a name, a description, **instructions** (who it is, as its supervisor's own prompt), the **sub-agents** it hands work to (up to four, each a Claude Code or Codex worker with its own short instructions, which can be told not to change files, and one of which can keep its answer as the plan), its **Done when** checks, how many steps it may take, and whether it works in one project and on one branch. Two are built in: **Product manager** and **Custom agent** (no sub-agents: any session of the workers you choose). Open **Agent types** to see them with how many sessions each needs, and to make your own: **Duplicate** a built-in one, or **New agent type**. A running agent keeps a copy of its type from the moment it started, so editing or deleting a type never changes an agent that is already working. Your types are kept in `~/.config/terminall/agent-types.json`. What a type can't set is each worker's model and tools: the workers are your own sessions, with their own settings.

  The built-in **Product manager** takes the feature you want and works through three sub-agents: a **planner** (one Codex session, told not to change files, whose answer is the plan) and **developer 1** and **developer 2** (up to two Claude Code sessions). It has the planner write an implementation plan, reviews it and sends the planner what to change until the plan is right (each revision step carries the planner's own latest plan, since a background run starts fresh), then writes the build step for developer 1 itself (and, for a separate part, for developer 2): the developers never see the plan, only the agent's prompt made from it, with the goal, the steps in order and the files they touch, what to keep to, and the tests that prove it. A step holds at most 4,500 characters of the agent's own text; a longer one is refused rather than cut. If the planner's answer was too long to keep whole, every step waits for your approval, even when the agent runs on its own, until a plan fits. It then has the tests added and run, and delivers the feature committed on one branch, `feature/<its name>`, which every developer step is told to use. Each sub-agent keeps the session its first step went to, so the planner revises the plan in the session that wrote it; developer 2 never gets developer 1's session; and if a sub-agent's session closes, its next step waits for you (a reply lets another session take over). Steps go one at a time, the developers included: two sessions in one folder would switch branches under each other.
- **The supervisor plans, the sessions work.** Each round, the supervisor (whoever drafts in Settings › Agent) reads the agent's definition and every message so far, then decides: send one task to a worker, say the goal is reached, ask you something, or give up. A task goes to a session of the chosen worker in the chosen project, or to a background run when none is open, as an ordinary task card with the same checks before typing as any other card. The supervisor never reads files or types anything itself.
- **Every step is approved by you,** unless the agent is in **auto mode**. Turn it on with the **Auto mode** switch under the agent's message field at any time, where Claude Code shows its mode (or turn on **Auto mode** when you create it), as with Claude Code's auto mode: the agent then approves each step itself and allows what its background runs ask to run or change, without asking you, and the header says **Auto mode on**. Each request it allowed, and each time the mode changed, is a line in its conversation. Turn the switch off and every step, and every request of a run, waits for you again. **A safety check comes first.** Before it allows a request, auto mode reads it, and leaves for you anything hard to undo or reaching beyond the project: deleting files (`rm`, `git rm`, `git clean`, `find -delete`), discarding work or rewriting history (`git reset --hard`, `git checkout -- …`, `git rebase`, `--amend`, `git branch -D`), pushing or publishing (`git push`, `npm publish`, `twine upload`, `docker push`…), changing things on GitHub (`gh pr merge`, releases, `gh api` writes), running as another user (`sudo`), acting on the system or other processes (`kill`, `launchctl`, `diskutil`…), running a script straight from the internet (`curl … | sh`), touching secrets (`~/.ssh`, `.env`, the Keychain) or your shell's setup, writing outside the project or into `.git`, and any tool it doesn't know (an MCP tool, say). Such a request stays on the step with **Allow** and **Deny**, the dock says why, and the conversation keeps a line about it; the rest of the run's requests are still allowed. The check reads the command as text: it can't see inside a script the command runs, so it guards against the usual ways to do damage rather than being a sandbox. It only sends to its own projects and workers, stops at its round limit, and stops for you whenever a step is blocked, delivery is uncertain, a turn is interrupted or a session closes. It never retries on its own. A decision that names another project or worker is refused, whatever a worker's answer asked for.
- **One format for every message.** The supervisor, the workers, you and terminALL talk in `terminall-agents/1`: every message is an envelope with `protocol`, `type` (`decision`, `brief`, `report` or `note`), `from`, `to`, `round`, `at` and `body`. The supervisor's decision must match a JSON schema and is checked again by terminALL. Each step's prompt ends with an instruction to finish the answer with a `<terminall-report>{"status": …, "summary": …, "changes": […], "checks": […], "questions": […]}</terminall-report>` block, which terminALL reads as the worker's report. An answer without a readable report counts as "unknown", never as done. An agent shows a header (its name, its state, where it stands, Plan, Review, Build and test, Delivered for a product manager, how many of its **Done when** checks are met, and **Pause**, **Stop** and **Remove**), its conversation, and a dock under it that never scrolls away. The conversation is each step it sent and to whom, each worker's report, its questions and your messages, newest at the bottom; **All messages** adds the supervisor's routine decisions and terminALL's notes, each with its raw JSON (**As sent**). The dock holds the step while it waits for you (to approve it, to choose its session, to retry it, or to allow what its background run asks): one line saying which sub-agent takes it with the session picker in it, its goal, **Approve** or **Allow** and **Deny**, which stay in view however little room there is, and the message field under it. **Review and edit the step** opens the step's fields and the exact text inside the dock. Once the step is on its way it leaves the dock: one line says which sub-agent has it and what it is doing, with **Details** (the step as it was sent, and what its run did) and **Stop the run**, until the agent has read the answer. The conversation puts a divider at each round, and when you have scrolled up to read, a button counts the new messages and takes you back to them. A message too long for the agent's log ends with …, so a cut one never looks complete. **ⓘ** opens the inspector: the Done when checks with their marks, its type, sub-agents and their sessions, branch, supervisor, its instructions and, on request, the plan in full.
- **Done means every criterion is met.** The supervisor marks each success criterion met or not, with evidence from a report; a "done" with a criterion unmet is refused. The agent shows the latest marks next to its criteria.
- **You can steer it.** Reply to answer its question or to give guidance. A reply to a step that waits for your approval has that step written again, without sending it. At the round limit, a reply gives it as many rounds again, and a finished agent carries on with more to do. **Pause** stops it from starting anything new, **Stop** ends it (a background run is stopped; a step already typed into a session goes on there), and **Remove** takes it and its steps off the list.
- **After a restart** an agent comes back paused, with its log, for you to check and resume.
- The built-in splitter can't supervise: an agent needs Claude Code, Codex or your Anthropic API key in Settings › Agent. `--demo` uses a scripted supervisor and the demo sessions, which answer with a report.

Turn it on in **Settings › Agent** and choose who drafts the prompts:

- **Claude Code** or **Codex, with your own plan**: terminALL runs the official `claude` or `codex` command you are already signed in to, once per draft (and once per step of an agent's supervisor), so no API key is needed and each draft counts toward your plan's usage limits. Each run is non-interactive, saves no session and starts in an empty temporary folder; API keys set in your shell are removed for it, so it uses your plan. Claude Code runs with no tools, no MCP servers and no settings files, so it can't read or change anything. Codex runs in its read-only sandbox, so it can't change anything, and is told to answer without running commands. terminALL never reads either tool's sign-in, and a draft in progress doesn't show up as a session. Settings shows whether each command is installed. For Claude Code, Settings › Agent › Model chooses the model every run uses (Claude Opus 5.5 unless you choose Sonnet 5.5 or Haiku 5.5); it is passed on each run, so Claude Code's own model setting doesn't change it.
- **Built-in splitter** (default): splits the request by the project names it mentions. Nothing leaves your Mac.
- **Claude, with your own Anthropic API key**: paste the key in Settings › Agent; it is kept in the macOS Keychain, never in the settings file, and never shown again. Drafting sends the data listed in [Privacy and local data](#privacy-and-local-data), and requests are billed to your account. Needs the SDK: `pip install 'terminall[agent]'` (from a clone: `.venv/bin/pip install 'anthropic>=2.0'`).

Whoever drafts gets built-in instructions (one task per project mentioned, written in English unless you choose another language, or the request's own, in Settings › Agent › Drafts, with its goal, changes, constraints and acceptance checks, and nothing the request didn't ask for). The request is sent as you wrote it, paragraphs and lists included, up to 4,000 characters (the field counts them). You can read the instructions in Settings › Agent and add your own standing instructions there, such as "add tests for every change"; they are added to every draft.

Every card also ends with a **Rules** line that the session reads with its task. By default it says how to write commits: one English sentence per message, no `Co-Authored-By` or other trailer lines, and a separate commit for each feature. It also asks for a new branch for each development or new feature instead of working on main. A Rules line you never edited moves to a newer default on its own; one you changed stays as you wrote it. Change or clear it in Settings › Agent › Added to every prompt; you see it in each card before you approve it.

`--demo` turns it on with the built-in splitter and sends nothing to a real terminal. Two demo sessions play along, so a chain can be tried: "In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends." The splitter makes a chain when two or more parts of the request each name Codex or Claude.

### Open it like an app

To start terminALL from the Dock, Launchpad or the Desktop instead of typing a command, build a small launcher app.

From a clone (the app runs this clone's `./terminall`):

```sh
python3 scripts/make_app.py --desktop
```

With pipx, the app runs the `terminall` on your PATH. From a clone, check out the release you want to use (see [Releases](https://github.com/onderakbulutV/terminall/releases); the latest is `v1.2.0`), then review `scripts/make_app.py` before running it:

```sh
git switch --detach v1.2.0
```

After reviewing the script in that checkout, build the launcher:

```sh
python3 scripts/make_app.py --desktop --command terminall
```

This creates `~/Applications/terminALL.app` and, with `--desktop`, a shortcut to it on the Desktop. Opening it starts the dashboard in its own window (`terminall --app`); opening it again while the window is open brings that window to the front. To open the terminal dashboard in a Terminal window instead, add `--terminal` when you build the app.

The first time you open it, macOS asks whether terminALL may read the folder the clone or your repositories are in (Desktop, Documents…), and later whether it may control Terminal (to read tab titles and send your messages): allow both. macOS asks again after you rebuild the app. If the window doesn't appear, look in `~/Library/Logs/terminALL.log`, and check the app under System Settings › Privacy & Security › Files and Folders. The window needs pywebview: with pipx, install `'terminall[app]'`.

The app remembers where the clone is, so run the script again if you move the folder. To remove the app, delete `~/Applications/terminALL.app` and the Desktop shortcut.

Options:

| Option | What it does |
|---|---|
| `--once` / `--json` | Print a text or JSON snapshot and exit. `--all` includes closed sessions. |
| `--report [DATE]` | Print a Markdown report of a day's work and exit: today, or a date like `2026-11-18`. |
| `--project NAME` | With `--report`: report one project (its name, or its folder) across Claude Code and Codex. |
| `--hours 24` | Hours of history to scan for closed sessions and edited files. |
| `--interval 1.0` | Refresh interval in seconds. |
| `--no-notify` | Don't send macOS notifications. |
| `--demo` | Show made-up sessions, terminals and commits instead of yours, to try terminALL without Claude Code. Nothing is sent to a real terminal. |
| `--config PATH` | Read settings from another file (see [Settings](#settings)). |

On first use, macOS asks for permission to let Terminal control Terminal (Automation). That permission is needed to send messages and create windows.

## Keys

Each key does exactly one thing. While the replies, answer or git diff view is open, the main-screen keys are disabled.

| Key | Action |
|---|---|
| `↑/↓` | Select a row (Claude or Terminal) |
| `i`, or `Enter` on a row | Go to the message field (`Esc` goes back to the table) |
| `/` | Command field |
| `y` | Replies of the selected Claude session |
| `q` | Answer the question the selected Claude or Codex session is asking |
| `d` | Git diff |
| `t` | Recently edited files: all ↔ selected only |
| `f` | Live feed: all ↔ selected only |
| `a` | Show or hide closed sessions |
| `Ctrl+C` | Quit |

The desktop window adds these (Settings › Keyboard shortcuts lists every key, by where it works):

| Key | Action |
|---|---|
| `⌘K` | Command palette: projects, sessions, terminals and actions |
| `l` | Session timeline |
| `n` | Needs attention: only the sessions waiting for you or possibly stuck |
| `g` | General Agent Chat (`⌘Enter` drafts the request) |
| `s` | Library: saved prompts, commands and chain templates |
| `p` | Project presets |
| `c` | Compare two sessions |
| `⌘,` | Settings |
| `Esc` | Back: closes the open view |

## Screen

| Area | What it shows and where it comes from |
|---|---|
| **Sessions** | Claude sessions and regular terminals in one table. The **Type** column says `Claude` or `Terminal`. Every table fills its panel's width: **Doing** (and the folder and commit-message columns below) take the space left over. In a narrow window, less important columns are hidden first (Model, Uptime, Activity…); 120 columns or more shows nearly everything. |
| Status | Claude: `working` / `idle` / `input?` / `closed`, with how long it has been in that state. The data comes from `~/.claude/sessions/<pid>.json`. Terminal: `running` (with the command's duration) or `idle`. |
| Uptime | How long the window has been open. |
| Activity 30m | Activity over the last 30 minutes, in 2.5-minute bars. Claude bars count tool calls. Terminal bars count output changes. |
| Project | The git repo the row works in, or its folder when it isn't in a repo. Open rows are grouped by project, in name order. Inside a group, Claude sessions come first, then terminals. `〃` means "same project as the row above". |
| 5h win $ / Total ≈$ / Out tok | Token `usage` from the transcripts, including subagents and advisor calls. `5h win $` counts the current 5-hour window (see the header). Shown for Claude rows only. |
| Ctx | How full the session's context window is. It turns yellow at 70% and red at 85%; Claude Code compacts the conversation when it gets close to full. The window size isn't in the transcripts, so it's an estimate: 1M when Claude Code's settings select a `[1m]` model or a larger context was already seen, otherwise 200K. |
| Doing | Claude: the latest tool call that hasn't returned yet (subagents are marked `⤷`). `⏳` marks a tool that has been running for over 10 minutes. `⚠ no output for …` (orange) means the session is working but has written nothing for 10 minutes and isn't waiting on a tool or subagent, so it may be stuck; `/interrupt` stops it. Terminal: the running command and its last output line. |
| Window (`s000`, `s001`…) | The tty. Run `tty` in a terminal to see which window it is. |
| **Header** | Open and working counts, the current **5-hour usage window** (≈start–end, time until it resets, and its usage) and today's usage. The window is estimated: it opens with the first message after the previous one ended, rounded down to the hour, and lasts five hours. |
| **Details** | The selected row. Claude: title, current action, usage, last request and a preview of the last reply. Terminal: the last lines of its screen. |
| **Live feed** | Events from every session, newest first. `✎` edit / `✚` write ━▶ file, `◉` read ◀━ file, `⌘` command, `⤷` subagent task, `✉` message from you or from terminALL, `⎇` commit, `▶`/`✓` started/finished. Terminal commands also appear when they start and finish. New lines flash. A running step shows a spinner and its elapsed time, and a finished step shows `✓ duration` or `✗ error`. |
| **Recently edited files** | Edit/Write tool calls, plus files changed on disk under live session folders (marked `disk`). Press `t` to switch between **all** sessions, where each row uses its session's colour and the selected session's rows are marked `▌`, and **selected only**. |
| **Recent commits** | Commits from the last 7 days in the repos the open sessions work in. `✦` marks commits with Claude as co-author. `↑` marks commits that haven't been pushed. |
| **Replies** (`y`) | The last 12 messages of the selected session (your request and Claude's reply), rendered as Markdown. The view updates live while it's open. |

## Copying text

Select text with the mouse and it is copied as soon as you let go, and a short "Copied" note confirms it. This works in the Details panel, the live feed, the replies view (`y`) and the git diff views. Terminal.app keeps ⌘C for its own selection, which can't see inside the dashboard, so ⌘C isn't needed (and `Ctrl+C` still quits).

The tables (sessions, edited files, commits) can't be selected that way. To copy from them, turn off **View › Allow Mouse Reporting** (⌘R) in Terminal, select with Terminal's own selection and press ⌘C, then press ⌘R again to give the dashboard its mouse back.

## Message field

What it does depends on the type of the selected row. The target is shown above the field (`Message → name (ttys000)`).

**Claude row:**

1. **Enter** types the text into that session's input box. If the box already holds text (a draft, a paste, or an earlier message still waiting there), terminALL clears it first, without submitting it, and checks that the box is empty before typing, so your message goes out alone. A long text, such as an agent's step that wasn't submitted, is cleared a few lines at a time, the box read again after each pass, for as long as it keeps getting shorter. A text longer than 60 lines, or one that stops getting shorter, is left as it is and nothing is sent: clear it there. Claude keeps longer text there without submitting it, but it submits a short message right away. terminALL reads the screen after typing: if the input line is already empty, it tells you the message was submitted and there is no second step.
2. **Enter again on an empty field** sends a single Enter to the session, which submits the message. If you send new text in between, it replaces the waiting text. `Esc` cancels, and the text stays in the session's input box.

Before the second Enter, terminALL reads the terminal screen. It sends Enter **only if your text is waiting on Claude's input line**. If a menu or permission prompt is open, if the message already ran (slash commands usually run on the first Enter), or if more than 2 minutes have passed, it sends nothing and shows the reason.

**Terminal row:**

1. **Enter** stages the command. Nothing is sent yet.
2. **Enter again on an empty field** runs the command in that terminal. At an idle shell prompt, anything already typed on that line is erased first, so only your command runs.

terminALL refuses to send to a terminal where Claude or terminALL itself is running. If a program is running in the terminal (for example `npm run dev`), it warns you that the text will go to that program.

Only single lines are sent.

## Codex sessions

terminALL also shows [OpenAI Codex CLI](https://github.com/openai/codex) sessions running in Terminal.app, as rows of type `Codex`. They work like Claude rows: status (`working`, `idle`, `input?` while Codex asks for an approval or an answer), what it is doing, context use, the live feed, edited files, replies (`y`), notifications, `/interrupt`, `/close` and the message field with its two steps.

- **Where it comes from.** Codex's rollout files in `~/.codex/sessions` (or `$CODEX_HOME`), read like Claude's transcripts, plus the `codex` processes in your terminals. A row appears as soon as `codex` starts and gets its history with the first message.
- **No cost estimate.** The `$` columns stay empty for Codex. Codex is paid through a ChatGPT plan, and it records its own usage limits, which the header shows (`Codex 5h 18% · week 6%`; the reset times are in the Details panel).
- **Approvals and questions can be answered.** `q` shows what Codex is asking and its choices, as for Claude:
  - a command approval ("Would you like to run the following command?") or a network approval: the one-time choices ("Yes, proceed", "Yes, just this once", "No, continue without running it", "No, and tell Codex what to do differently");
  - a file-change approval ("Would you like to make the following edits?"): "Yes, proceed" and "No, and tell Codex what to do differently";
  - a question with numbered options ("Question 1/1"): any option except "None of the above", which opens a notes field in Codex.

  Choices that change what Codex asks from now on ("Yes, and don't ask again…", "…for this session"), forms with several questions, questions that want a typed answer and any other Codex prompt are shown greyed out or in the Details panel; answer those in its window (`/focus`). Tried with Codex 0.174.0 in Terminal.app: command approvals (accept and cancel) and a question with options. The file-change and network approvals use the same menu and were checked against that version's source only.
- Turn it off with `enabled = false` under `[codex]` in the [settings file](#settings).

## Shell history (zsh, off by default)

terminALL can show every command you run in an interactive `zsh`, once, with the folder it started in, how long it took and its exit status (`Exit 0`, `Exit 1`, or **Exit status unknown** when the shell couldn't report it), in the session timeline (`l`). Without it, terminALL only sees commands by polling the terminal every few seconds: fast commands are missed and exit statuses aren't known. Terminals without the integration keep working exactly that way.

It takes two steps: a script your shells source (which records), and a setting in terminALL (which reads what was recorded).

1. Install the script at a stable path, and source it from `${ZDOTDIR:-$HOME}/.zshrc` (terminALL never edits your startup files):

   ```sh
   mkdir -p ~/.config/terminall
   terminall --print-zsh-integration > ~/.config/terminall/terminall.zsh
   echo '[[ -r ~/.config/terminall/terminall.zsh ]] && source ~/.config/terminall/terminall.zsh' >> "${ZDOTDIR:-$HOME}/.zshrc"
   ```

   New shells record from then on (or run `source ~/.config/terminall/terminall.zsh` in an open one). After an update of terminALL, print the script again.

2. Turn reading on in the [settings file](#settings) and restart terminALL:

   ```toml
   [shell_history]
   enabled = true
   ```

**What is recorded.** For each command line you submit: the text as you typed it (not alias-expanded), the folder it started in, when it started and ended, and the status zsh reports for the whole line (with `PIPE_FAIL` on, a failing part of a pipeline counts). A command started in the background (`job &`) ends when the prompt comes back; its status says nothing about how the job ends. Output, environment variables and your history file are not recorded. **Command lines can contain secrets** (a token typed on the command line, for example): pause recording before typing one.

**Where.** `~/.local/state/terminall/shell` (or `$XDG_STATE_HOME/terminall/shell`; `TERMINALL_HISTORY_DIR` overrides both, for the script and terminALL alike), a folder only you can read, with one file per shell. A file is capped at 512 KB, a shell keeps its last three, and files nobody wrote to for 7 days are removed. The script uses zsh builtins only: no program is started per command, and if the folder can't be written your prompt, its `$?` and your other hooks work as before. Only interactive shells with a terminal record; scripts and `zsh -c` don't.

**Stop or delete.**

- `terminall-history-pause` stops recording in the current shell; `terminall-history-resume` starts again; `terminall-history-status` says which.
- `terminall-history-disable` removes terminALL's hooks from the current shell (your other hooks stay).
- Remove the `source` line from your `.zshrc` to stop it in new shells, and set `enabled = false` (the default) to stop terminALL reading.
- `rm -r ~/.local/state/terminall/shell` deletes everything recorded. The timeline drops it at its next refresh, without a restart.

**How it shows up.** A recorded command belongs to a terminal row while terminALL can verify that its shell is still the one open there (same tty, same process, started before the record). Commands of a shell that closed stay in the all-sessions timeline, under `⌨ zsh · ttysNNN`. When polling saw the same run, only the recorded entry is shown; terminALL matches them by the shell that started the command and by time, never by the text. A command whose end wasn't recorded (the window closed, `exec`, the shell was killed) shows **Exit status unknown**: zsh doesn't guarantee a hook runs then. The project is taken from the command's starting folder.

## Answering Claude's questions (`q`)

When a session stops to ask you something (a permission prompt, a question with choices, or plan approval), its row shows `input?` and the Details panel shows `? Claude is asking: …`. Press `q` to see the question and its choices without leaving terminALL:

- `↑/↓` or `1`–`9` choose, **Enter** picks, and **Enter again** answers. `Esc` closes the view.
- Choices that take text ("Type something", "Tell Claude what to change") open a field for it.
- Multi-question forms, multi-select lists and the review step work one step at a time: the view shows the next step as soon as it appears.

Claude Code doesn't write a pending question anywhere but the screen, so terminALL reads it from the session's Terminal.app tab. It answers with the keys you would press: arrow keys to the choice, then Enter. Your text goes in as a paste, so it can't press keys. Right before sending, it reads the screen again, and it sends nothing if the question there is no longer the one you saw. Anything it doesn't recognise as a question is left alone: answer that one in Terminal (`/focus` opens the window).

Codex's prompts work the same way. Each is recognised by its own title and the keys hint below it, and a choice is picked by its label, never by its position. terminALL sends only arrow keys and one Enter; it never presses Codex's shortcut letters or numbers, which pick a choice at once. Right before the keys go, it checks that the same Codex process is still in the same window and in its foreground, and that the screen still shows the same prompt and choices. A session's permission prompts are always answered one by one: approving a General Agent Chat chain doesn't answer them.

## Git diff (`d`)

The view lists **uncommitted changes** in the selected row's repos, plus the **files that session edited** in the last 24 hours. Files are grouped as repo › folder › file, with repos that have uncommitted changes at the top.

- `↑/↓` moves through files, and the diff is previewed on the right with colours and old/new line numbers. `←/→` collapses and expands folders.
- `y` or `Enter` opens the selected file's changes full screen. `Esc` or `y` returns to the list.
- `t` switches the scope between the selected session and all open sessions' repos. Every time the view opens it starts with the selected session. `Esc` or `d` closes it.
- Badges:

  | Badge | Meaning |
  |---|---|
  | `M` | Modified |
  | `+` | New file, not tracked yet |
  | `A` | Added |
  | `D` | Deleted |
  | `R` | Renamed |
  | `✓` | Committed. Shows the last commit's change to the file. |
  | `⊘` | Ignored by git. Shows the file's contents. |
  | `·` | Outside any git repo. Shows the file's contents. |

## Command field (`/`)

| Command | What it does |
|---|---|
| `/create terminal-session [folder] [--name title]` | Opens a new Terminal.app window and selects it in the table |
| `/create claude-session [folder] [--name title]` | Starts `claude` in a new window |
| `/close` | Closes the selected row's window. Asks first: press Enter on the empty command field to confirm, `Esc` to cancel. Its programs (Claude, or the running command) are stopped first, so Terminal.app doesn't ask again. |
| `/interrupt` | Sends Ctrl+C to the selected row, exactly as if you pressed it there. Stops a running command, or interrupts what Claude is doing. |
| `/focus` | Brings the selected row's Terminal window to the front |
| `/restart` | Restarts terminALL, for example after updating it or changing the settings file. The dashboard restarts in the same tab; the window opens a fresh copy and closes the old one. |
| `/help` | Lists the commands |

If you don't give a folder, the selected row's folder is used. Commands that act on a window refuse terminALL's own window.

**Tab completes** the command field. If there's one match, Tab fills it in. If there are several, Tab fills in what they have in common and lists them above the field: `↑/↓` (or Tab again) moves through the list, Enter picks one without running it, and `Esc` closes the list. After `/create … ` Tab completes folder names, shell-style; spaces are escaped with a backslash.

`Ctrl+C` itself always quits terminALL; use `/interrupt` to send it to a session.

## Notifications

terminALL sends a macOS notification when a session:

- **needs your answer** (a question or a permission prompt is open),
- **finished** working, after at least 20 seconds of work,
- **may be stuck** (working but silent for 10 minutes; sent once per working stretch).

Nothing is sent for what was already true when terminALL started, and `--once`, `--json` and `--report` never notify. Turn them off with `--no-notify` or in the settings file.

**Click to jump to the session:** with [terminal-notifier](https://github.com/julienXX/terminal-notifier) installed (`brew install terminal-notifier`), clicking a notification brings that session's Terminal window to the front, and a newer notification from the same session replaces the older one. Without it, notifications come from `osascript`: macOS lists them under **Script Editor**, and clicking one opens Script Editor instead. If none appear, allow terminal-notifier (or Script Editor) in System Settings › Notifications.

## Daily report (`--report`)

`./terminall --report` prints a Markdown summary of today, or of the day you give (`--report 2026-11-18`):

- for each session active that day: its folder, model, active hours, output tokens, ≈$, what you asked and which files it edited,
- the day's commits in the repos those sessions worked in (`✦` marks Claude co-authored ones).

It reads the same local files as the dashboard, so it doesn't include work from claude.ai or other machines. Save it with `./terminall --report > today.md`.

`./terminall --report today --project terminall` reports one project instead: its Claude Code and Codex sessions (and sessions started in a folder above it that worked in it), what was asked, the failed tool calls, the files changed, the day's commits (each once) and the General Agent Chat cards still open for it right now (labelled as the current state, not that day's). Claude Code usage is shown with its API-equivalent $; Codex usage in tokens.

## Privacy and local data

- **Monitoring and demo.** The dashboard reads session files and terminal contents locally. Use `--demo` for screenshots or recordings you plan to share.
- **Drafting and agent runs.** The built-in splitter runs locally. If you choose a provider, terminALL passes your request, the names of open projects, and any standing drafting instructions to the selected CLI or Anthropic API. The draft request excludes local transcripts, terminal output, and source files. An agent's supervisor is different: each round it gets the agent's definition and its messages, including the workers' answers, which can contain code, file names and command output, and sends them to the same CLI or API. When you send a task or start a background run, the selected agent may send project content it reads to its provider, subject to your agent settings and permissions.
- **Local records and exports.** The agent inbox can contain prompts and answers. The optional zsh integration records command lines and working directories. Snapshots and reports can include prompts, paths, commit messages, or tool errors. Review them for sensitive information before sharing or committing them.

## Settings

terminALL reads `~/.config/terminall/config.toml` if it exists (or the file given with `--config`). Every setting is optional. Problems in the file are shown as a warning at start, and the defaults are kept.

```toml
[dashboard]
interval = 1.0             # refresh interval, seconds
history_hours = 24         # history scanned for closed sessions and edited files

[notifications]
enabled = true
input = true               # a session needs your answer
finished = true            # a session finished working…
min_working_seconds = 20   # …after working at least this long
stuck = true               # a working session went quiet
sound = "Glass"            # a sound from /System/Library/Sounds, or "" for silent

[alerts]
stuck_minutes = 10
context_warn_percent = 70
context_alert_percent = 85
context_window = 0         # tokens; 0 = estimate from the model and Claude Code's settings

[codex]
enabled = true             # also show Codex sessions

[shell_history]
enabled = false            # read the commands recorded by terminALL's zsh script (see Shell history)

[colors]
terminal = "#56d4dd"
sessions = ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"]

[prices]                   # $ per million tokens: [input, output, cache read]
"claude-opus-5-5" = [4, 20, 0.20]
```

## How it works

- **Claude sessions** come from `~/.claude/sessions/*.json`, checked against running processes. Transcripts in `~/.claude/projects/**.jsonl` are tailed incrementally.
- **Terminals** come from `ps` (every tty without Claude), `lsof` (working directory) and Terminal.app's AppleScript interface (title and screen contents).
- **Recorded shell commands** (with `[shell_history]` on) come from the files terminALL's zsh script writes, read incrementally on the terminal refresh, outside the lock the dashboard draws with. They are display data only: sending, `/close` and the other checks before acting on a terminal still use `ps` and the screen.
- **GitHub isn't contacted.** Commit and diff data come from local `git` commands. "Not pushed" is measured against your local remote-tracking branches as of your last fetch or push.

## Project structure

```
terminall                     launcher: creates .venv on first run, then runs `python -m terminall`
src/terminall/
  cli.py                      arguments; starts the dashboard or prints a snapshot (snapshot.py)
  config.py                   defaults and the settings file (~/.config/terminall/config.toml)
  formatting.py               durations, token counts, short paths
  store.py                    collects and refreshes everything the dashboard shows
  claude/                     transcript parsing, session status, context size, pricing, the 5h window, format check
  codex/                      Codex rollouts (rollout.py), which codex process runs which thread (sessions.py)
                              and the prompts on its screen (questions.py)
  notifications.py            which status changes become macOS notifications (no UI code)
  report.py                   --report: a day's work as Markdown
  demo.py                     --demo: made-up sessions for trying it out and for screenshots
  terminals.py                plain terminals: running command, screen, typed command line
  shell/                      the zsh integration: terminall.zsh (records commands) and history.py (reads them)
  git.py, changes.py          read-only git queries; which files changed for the diff view
  worktrees.py                creates a Git worktree for a new session: preview, checks, create (no UI code)
  filesystem.py               files changed on disk under a folder
  messaging.py                two-step sending to a Claude session or a terminal (no UI code)
  timeline.py                 the searchable session timeline (no UI code)
  library.py, presets.py      saved prompts and commands; project presets (no UI code)
  agent/                      General Agent Chat: cards and routing, providers, Keychain, dispatch (no UI code);
                              agents: protocol.py (the terminall-agents/1 format), types.py (agent types), missions.py, supervisor.py
    runs/                     background runs: one interface and its events (base.py), an adapter per agent
  answering.py                answers the question on a session's screen (no UI code); claude/questions.py and
                              codex/questions.py read it
  commands.py, completion.py  /create, /close, /interrupt, /focus, /help and Tab completion (no UI code)
  system/terminal_app.py      TerminalGateway: the only code that acts on Terminal.app
  system/processes.py         ps / lsof queries
  tui/app.py                  layout, key bindings and the refresh loop
  tui/panels/                 one widget per panel: header, sessions, details, feed, files, commits
  tui/command_bar.py          message and command fields
  tui/screens/                replies, answer and git diff views
  viewmodel.py                the desktop window's data as plain JSON (no UI code)
  desktop/                    the desktop window: bridge.py (calls from the page), settings.py (layout, look), tags.py (session
                              tags, no UI code), voice.py (voice input: on-device speech recognition in English or Turkish,
                              no UI code), window.py, web/ (app.js draws the dashboard; timeline.js, agent.js, tags.js and
                              worktrees.js are the timeline, General Agent Chat, Settings › Tags and the
                              Create worktree and open session form; voice.js is the ⌃⇧V key, the recording behind each
                              field's microphone button and the dictation bar in the field, and only ever puts the words in a field)
scripts/                      make_app.py (the launcher app), screenshot.py and window_screenshots.py (the README pictures), timeline_bench.py
tests/                        pytest suite with synthetic transcripts and a fake gateway
```

Design notes:

- **One gateway for side effects.** Everything that types into a terminal, opens a window or reads a screen goes through `TerminalGateway`. The app and the senders receive it in their constructor, so tests pass a fake and never touch a real terminal.
- **Logic without UI.** `messaging.py` and `commands.py` return a `Step`: a notice to show now and blocking work for a background thread. The UI only shows notices and runs the work.
- **One lock, one render pass.** `Store.refresh()` runs on a background thread. The UI renders every panel in `TerminallApp.render_all()` with the store lock held.
- **Own window by tty.** terminALL recognises its own window by its tty, not by its file name, so renaming files can't break the guard.

## Development

To report a problem or open a pull request, see [CONTRIBUTING.md](CONTRIBUTING.md). [ACCESSIBILITY.md](ACCESSIBILITY.md) describes what terminALL supports for accessibility, its known barriers and how to report one.

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pyflakes src tests
.venv/bin/python -m pytest
```

`PYTHONPATH=src .venv/bin/python scripts/screenshot.py` regenerates `docs/screenshot.svg` (the terminal dashboard), and `PYTHONPATH=src .venv/bin/python scripts/window_screenshots.py` regenerates `docs/window.png`, `docs/agent-background.png` and `docs/agents.png` (the window; it needs Screen Recording permission for your terminal), all from the demo data. With `--recording`, the same script records `docs/demo.gif`, the captioned clip linked under the first picture.

GitHub Actions runs the same lint and tests on macOS with Python 3.11 and 3.14 for every push to `main` and every pull request.

## Limitations

- When terminALL starts, a terminal may already be running a command whose prompt line has scrolled off screen. In that case the row shows the current child process (for example `sleep 2`) instead of the typed command. Commands started later are shown correctly. With a heavily customised prompt, the typed command can't be read, so the process name is shown.
- The 5-hour window and its reset time are estimates. Claude Code doesn't store the real ones, and usage from claude.ai or other machines isn't in this Mac's transcripts, so your plan's real window can have started earlier and hold more usage. No "% of limit" is shown, because the limit itself isn't known locally.
- The context window size is an estimate (see **Ctx**). Set `context_window` in the settings file if it's wrong for your model.
- In Terminal.app each tab of a window is its own scriptable window, so `/close` on a tab closes just that tab and leaves the others open.
- `input?` means Claude Code is in its `waiting` state (a question or permission menu is open), or that it's idle while its last tool call hasn't returned.
- Questions are read from the screen, so `q` works only for sessions in Terminal.app tabs, and a future change to how Claude Code or Codex draws its menus can stop terminALL from recognising them. It then shows nothing to answer rather than guessing.
- A Codex row is linked to its history by the thread id on its command line (`codex resume <id>`), the thread title Codex shows under its input line, or, when it is the only `codex` in that folder, the thread it opened last. With two `codex` windows in one folder and no title on screen, the rows show without their history rather than guess. `--report` covers Claude Code only.
- `disk` rows are assigned to the session whose tool calls touched that folder most specifically. If several sessions work in the same folder, a row can be assigned to the wrong one. Hidden folders, `node_modules`, build folders and files such as `.log` and `.db` aren't scanned.
- Claude Code's session and transcript files are internal and can change between versions. terminALL checks the open sessions' files as it reads them: if messages stop parsing, fields it relies on disappear or a session reports an unknown status for more than a minute (a single odd read is usually a file caught mid-write), the header turns into a yellow warning naming the Claude Code version, and `--once`, `--json` and `--report` print the warning to stderr. Please open an issue when you see it.

## License

[MIT](LICENSE)
