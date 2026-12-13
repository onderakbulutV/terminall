# terminALL app (Electron)

The next terminALL: a macOS app with the terminals inside it, built with Electron, TypeScript and React
(zustand for state, Tailwind CSS for styling). It is an early prototype; the Python app at the repository root
is still the one to use.

## Develop

```sh
cd app
npm install          # also builds node-pty for Electron
npm run dev          # the app with live reload
npm run demo         # the same on made-up data (see Demo mode)
npm test             # vitest
npm run typecheck
npm run dist         # an unsigned arm64 .dmg in app/dist
```

## Demo mode

`npm run demo` (or `TERMINALL_DEMO=1 npm run dev`, or the built app started with `--demo`) opens the app on
made-up data only, for screenshots and manual checks: three Claude Code sessions and a Codex one in three
projects, with their costs, feed, commits and a question on screen. The demo writes them as real files into a
new temporary folder that stands in for the home folder (`.claude`, `.codex`, `terminall-demo/` with small git
repositories, and `.config/terminall` for the settings, library and tags), and the dashboard reads only that
folder: its sessions' processes and screens are made up, so ps and lsof are never asked about yours. It posts no
notifications, keeps an API key in memory only, and the terminals open in the demo's projects folder. The folder
is removed when the app quits; when the app is killed first (Ctrl-C in the terminal that runs `npm run demo`
sends the signal twice), the next demo removes it. The window's own storage goes to
`~/Library/Application Support/terminALL Demo`, apart from the real app's. The data is in `src/core/demo` (the
Python app's `demo.py`).

## Command line

Started with one of these, the app prints the answer to stdout and quits without opening a window:

```sh
terminALL.app/Contents/MacOS/terminALL --report                 # today's work, as Markdown
terminALL.app/Contents/MacOS/terminALL --report 2026-11-18      # another day
terminALL.app/Contents/MacOS/terminALL --report today --project acme-api   # one project (its name or folder)
terminALL.app/Contents/MacOS/terminALL --json [--all]           # the open sessions (--all: closed too) as JSON
```

In development, `npx electron . --report` runs the built app (`npm run build` first). With `--demo` they read the
demo's made-up world.

## Layout

| Folder | What it holds |
|---|---|
| `src/main` | the main process: the window, the menu, and the terminals (`TerminalService` keeps each shell by id) |
| `src/preload` | the only bridge to the page: a small typed API (`window.terminall`) |
| `src/shared` | what both sides agree on: channel names and API types |
| `src/renderer` | the page (React): the tab store (zustand), each terminal's xterm.js view, the components |

The page has no Node access. Only the main process starts shells; each one is the user's login shell, so
commands such as `claude` and `codex` are found even when the app is opened from Finder.
