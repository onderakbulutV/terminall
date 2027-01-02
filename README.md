# terminALL

[![tests](https://github.com/onderakbulutV/terminall/actions/workflows/tests.yml/badge.svg)](https://github.com/onderakbulutV/terminall/actions/workflows/tests.yml)
[![latest release](https://img.shields.io/github/v/release/onderakbulutV/terminall)](https://github.com/onderakbulutV/terminall/releases)
[![license: MIT](https://img.shields.io/github/license/onderakbulutV/terminall)](LICENSE)
[![website: terminall.io](https://img.shields.io/badge/website-terminall.io-6e40c9)](https://terminall.io)

terminALL is an open-source macOS app for working with your AI coding agents in one window. See every agent session on your Mac and which one needs you, run them in terminals inside the app, chat with your agents with every step shown and asked first, and let agents plan, build and test a feature through your own sessions, choosing the model that suits each step.

Supported today: Claude Code and Codex, with more agents to come.

**Website:** [terminall.io](https://terminall.io)

![terminALL with three workspaces in the sidebar, each with its main branch and the sessions working in it, and the overview: the session that waits for you first, then those working, a session's details, edited files and recent commits](docs/window.png)

<sub>On made-up data from the demo (see [Try the demo](#try-the-demo)).</sub>

## What you can do with it

**See which session needs you.** Every Claude Code and Codex session on your Mac is a row with its status, what it is doing, its model and context. The sidebar groups them by workspace (a folder you work in) and lists the ones waiting for you first in its Overview. The overview itself starts with the sessions that wait for you or work and folds the idle ones into one line; its **View** menu adds closed sessions, cost, tokens and a live feed of everything they do. A macOS notification tells you when one starts waiting. `y`, `d` and `l` show a session's replies, its git changes and a timeline of what it did, and `q` answers a question asked by a session in one of terminALL's terminals. A session running elsewhere, in Terminal.app or an editor, can be read, and continued in terminALL with a right-click.

**Work in terminals inside the app.** A workspace's **+** menu starts a chat with Claude or Codex, drawn by terminALL, or opens Claude Code, Codex or an empty shell in a terminal tab. Drag tabs to reorder them. The side panel on the right (⌥⌘B) has four views, chosen with its icons at the top: Files, a chat of its own, the session in the middle followed as a chat, and Source Control. When terminALL closes and opens again, its tabs come back as they were, each session continued with its conversation.

**Give each agent its own worktree.** Each workspace in the sidebar lists its main checkout and its worktrees, with the sessions working in each. **New worktree** makes a branch in a folder of its own, can copy the main checkout's ignored `.env` files into it, and opens Claude Code, Codex or a terminal there; **Remove worktree** says first what would be lost.

**Browse and edit files.** The side panel's Files view browses your workspaces' folders and worktrees. A file opens in a tab: edit it and save with ⌘S (a save never overwrites an agent's newer change without asking), and preview images, Markdown, CSV and PDF files.

**Follow a session as a chat.** The side panel's Current session chat shows the session in the middle as a conversation, and follows the middle as you switch tabs: your messages, its answers, each tool it used, how long it thought, and what it is doing right now. You keep typing in the terminal.

**Chat with Claude and Codex.** A chat runs Claude Code (through its SDK) or Codex (through its own server) in a folder, on your own subscription. Answers stream in with Markdown; each command or file change shows as one line, with its details a click away, and a file change or a command waits for your **Allow** (Claude Code runs read-only commands, such as listing files, without asking). Chats are kept between runs: writing in an ended one picks it up again.

**Commit, sync and merge without leaving the window.** **Source Control** is one of the side panel's views: the changed files of each repository (a click shows the diff in the middle), one message field, and one button that commits, syncs or publishes the branch, with pull, push and fetch in its menu. Comment on a changed file's lines in its diff and send the comments to a Claude Code or Codex session in that repository as one message. Switch or create a branch from the branch in the status bar. Connect GitHub in Settings › GitHub, through your own GitHub CLI sign-in, to see a repository's pull requests, open one and merge it.

**Orchestrate a feature with agents.** Give an agent a goal and the checks that mean it is done. **Ally**, the part of terminALL that leads every agent, works round by round, giving tasks to your sessions or to background runs and reading each answer before deciding the next step. It decides how the work is done: a small fix goes straight to a developer, anything larger is planned first, then built, tested and committed on a branch of its own, and a question is only looked into. Ally decides how many developers the work needs and who does each step, among the coding agents installed on your Mac, and hands the work over with what the next one needs to know. For each step it runs in the background it also chooses the model from the ones you allow in Settings › Agents, the strongest for planning, building and review and a faster one only for steps that just read. You approve each step, approve only the plan, or turn on **Auto mode**: it approves its own steps within the projects, workers and rounds you gave it, runs them in the background and allows what they ask unless it looks risky, and the Agents icon shows how many agents wait for you. In Settings › Agents you can also let two steps that change different files run at the same time, each in a worktree of its own, and let read-only helpers work beside a step; both are off until you turn them on.

**Know when it is really done.** Give a project a check command, such as its tests, in Settings › Ally: it runs before an agent counts as done, and a failed check goes back to the agent. An agent that stops making progress plans again or waits for you, and time limits say how long an agent and each of its steps may work.

**Deliver as a pull request.** With GitHub connected, **Deliver** on a finished agent shows its commits and the pull request's text, checks them for secrets and private paths, then pushes the branch and opens a draft pull request. **Watch** sends failing checks and review comments back to the agent, and nothing is merged until you click **Merge**.

![An agent's conversation, delivered: its phases from plan to delivery, and its rounds, with Codex planning and Claude Code building and testing in the background, ready to be delivered as a pull request](docs/agents.png)

**Learn from each piece of work.** Every project has notes: a Markdown file you write in **Notes**, on the left. Ally reads it whenever an agent works there, and when an agent is done it may suggest up to three more, such as a command that has to run before the tests. A suggestion is added only when you keep it, as it is or edited. The notes are in terminALL's own folder, not in the repository, a repository's worktrees share them, and they never widen what an agent may do.

**Build your own agents.** You don't need to: Ally decides how each piece of work is done. For work that always goes the same way, such as a security review, make an agent type. It is defined once and used for any number of agents: its instructions, up to four sub-agents (each a part of the work with a session of its own), the checks that mean it is done, and its limits. Agents (`g`) are off until you turn them on in Settings › Agents; Settings › Ally is where you choose the coding agent Ally thinks with.

**Sign in with your own subscription.** Settings › Providers shows each agent, the account and plan it is signed in with, and **Sign In** or **Sign Out** beside it. Signing in runs the agent's own sign-in in a terminal tab and finishes in your browser; terminALL never sees your password or token. When a chat or a step stops because an agent isn't signed in, **Sign In** appears right there.

**And more:** a Library of saved prompts and project presets (`s`, `p`), a search (⌘K, or the magnifying glass at the top) that finds files, chats and sessions, starts a chat or an agent and goes to any view or Settings page, dictation into any message field (⌃⇧V, recognised on this Mac), and a right-click on a session to continue it in terminALL or close it.

![A Claude Code session in the middle, with its details and replies, and followed as a chat in the side panel: its messages, each tool it used and what it is doing now](docs/follow.png)

## One protocol for every agent

terminALL talks to its agents through one protocol of its own, so a chat and an agent's background step work the same way whichever agent does the work. Each agent has a driver that speaks the agent's own interface (Claude Code's SDK, Codex's server) and turns what it does into the same plain events: the session it started, its replies, each tool it uses, each permission it asks for, with what exactly it wants to run or change, and the end of its turn. Every driver passes the same tests. Adding an agent to terminALL means writing one driver, and it then works in chats and in agents' steps alike. The protocol is versioned and kept to plain data, so a driver can later run in a process of its own; for now it is internal to the app.

## Install

terminALL runs on macOS on Apple silicon.

1. Download `terminALL-2.3.4-arm64.dmg` from the [latest release](https://github.com/onderakbulutV/terminall/releases/latest).
2. Open it and drag **terminALL** to **Applications**.
3. Open terminALL. It is signed with an Apple Developer ID and notarized by Apple, so macOS only asks once whether
   to open an app downloaded from the internet.

terminALL runs the [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and [Codex](https://github.com/openai/codex) you already have, when they are new enough. If you don't have one, click **Install** beside it in Settings › Providers: terminALL downloads a copy of its own (about 160 MB for Claude Code, 140 MB for Codex) from npm and checks it before it runs. Nothing is downloaded until you click. Then sign in there with your own Claude or ChatGPT subscription. terminALL has no API key option.

The first time you open it, **First steps** takes you through it: connect a coding agent, choose a folder, and ask for something. Search for "first steps" (⌘K) to open it again.

The copy terminALL downloads is for its chats and agents. To type `claude` or `codex` in terminALL's terminals, install them yourself; both use the same sign-in.

`git` is used for the commit and diff panels.

## Try the demo

The demo shows made-up sessions, projects and commits. It doesn't read your own sessions or repositories, sends nothing to them, and keeps its settings apart from yours.

```sh
open -a terminALL --args --demo
```

Things to try: `y` for a session's replies, `d` for its git changes; **Agents** in the activity bar, then **+** to start an agent on one of the demo projects (its steps are scripted and run without any AI).

## Good to know

- **Watching is local.** terminALL reads the files the coding agents keep under `~/.claude`, `~/.codex` and `~/.grok`, and doesn't change them. Watching sessions makes no network calls and doesn't use your plan.
- **Chats and agents use your subscription.** A chat, an agent's step or a draft runs Claude Code or Codex on your own Claude or ChatGPT subscription, so it counts against your plan as using them directly does. The $ values in the overview estimate API-equivalent usage, to compare sessions; your charges depend on your plan.
- **You approve what changes things.** Claude chats ask before a file change or a command that isn't read-only; Codex chats ask before every command and file change, and can't reach the network. What a project's own files would make Claude Code or Codex run by itself, such as start-up commands and tool servers, is shown to you before it runs. An agent's steps wait for your approval, except for an agent you put in Auto mode. Auto mode doesn't wait for you: Claude Code's own reviewer and terminALL's rules turn down what deletes outside the project, reads keys or sends data out, and the agent goes on another way. Only a push, a pull request and a merge wait for you, and you can let an agent do those for its own branch. macOS keeps the commands of its Claude Code steps from writing outside the project or reaching a site it has no business with.
- **macOS asks for permissions when they are first needed:** to reach the folders your projects are in, and for the microphone and speech recognition, only when you dictate.

terminALL is an independent project. It is not affiliated with, endorsed by or supported by Anthropic or OpenAI. "Claude" and "Claude Code" are Anthropic's names, and "Codex" is OpenAI's name, for their own products; they are used here only to say what this app works with.

## Keyboard shortcuts

| Keys | What they do |
|---|---|
| ⌘K | Search files, chats, sessions and actions |
| ⌘T, ⌘W | New terminal, close the tab |
| ⌘1 … ⌘8, ⌘9 | The tab in that place, the last tab |
| ⌘⇧] / ⌘⇧[ | Next or previous tab |
| ⌘B, ⌥⌘B | Show or hide the sidebar, the side panel |
| ⌘0, ⌘, | The overview, Settings |
| `q` | Answer the selected session |
| `y`, `d`, `l`, `c` | Replies, git changes, timeline, compare two sessions |
| `s`, `p`, `g` | Library, project presets, Agents |
| ⌃⇧V | Dictate (press to start and again to stop, or hold it while you talk) |

In a chat, Enter sends and Shift+Enter starts a new line. Settings › Keyboard shortcuts lists them all.

## Command line

The app answers on the command line and quits, without opening a window:

```sh
/Applications/terminALL.app/Contents/MacOS/terminALL --report              # today's work, as Markdown
/Applications/terminALL.app/Contents/MacOS/terminALL --report 2026-11-18   # another day
/Applications/terminALL.app/Contents/MacOS/terminALL --json --all          # the sessions, open and closed, as JSON
```

## Privacy and local data

- **Watching and the demo.** Session files and the screens of terminALL's own terminals are read on this Mac; Terminal.app's windows are never read or typed into. Use the demo for screenshots or recordings you plan to share.
- **Chats and agents.** What you write in a chat, and an agent's goal and its messages, go to the agent you chose (Claude Code or Codex), which may read your project's files as it works, within the permissions you give it.
- **Updates.** Once a day terminALL asks GitHub which version is the newest, and sends nothing about you or your sessions. It downloads an update only when you choose to, and you can turn the check off in Settings › General.
- **Local records.** terminALL keeps its settings, chats, agents and Library in `~/Library/Application Support/terminALL`. Reports and JSON output can include prompts, paths and commit messages: review them before sharing.

## Build from source

You need Node.js 26 (the current LTS; `app/.nvmrc` names it) and the Xcode command line tools.

```sh
git clone https://github.com/onderakbulutV/terminall.git
cd terminall/app
npm ci
npm run dev        # the app with live reload
npm run demo       # the same on made-up data
npm test           # the tests
npm run typecheck
npm run dist       # an arm64 .dmg in app/dist (see app/README.md for signing)
```

[app/README.md](app/README.md) describes how the app is put together.

## Get involved

- **Questions and ideas:** [Discussions](https://github.com/onderakbulutV/terminall/discussions).
- **Something doesn't work, or a feature you need:** [open an issue](https://github.com/onderakbulutV/terminall/issues/new/choose). [ACCESSIBILITY.md](ACCESSIBILITY.md) lists what is supported and the known barriers. Use the demo for screenshots, and remove private details from anything you paste.
- **Fixes, tests and documentation:** see [CONTRIBUTING.md](CONTRIBUTING.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **A security problem:** don't open an issue; [report it privately](https://github.com/onderakbulutV/terminall/security/advisories/new), as the [security policy](SECURITY.md) describes.

## Third-party software

terminALL includes the [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript), used under [Anthropic's Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms), and [PDF.js](https://github.com/mozilla/pdf.js), under the Apache License 2.0, to show PDF files. Its other dependencies are under MIT-style licences.

## License

[MIT](LICENSE)
