# terminALL app (Electron)

The next terminALL: a macOS app with the terminals inside it, built with Electron, TypeScript and React
(zustand for state, Tailwind CSS for styling). It is an early prototype; the Python app at the repository root
is still the one to use.

## Develop

```sh
cd app
npm install          # also makes node-pty's spawn-helper executable
npm run dev          # the app with live reload
npm test             # vitest
npm run typecheck
npm run dist         # an unsigned arm64 .dmg in app/dist
```

## Layout

| Folder | What it holds |
|---|---|
| `src/main` | the main process: the window, the menu, and the terminals (`TerminalService` keeps each shell by id) |
| `src/preload` | the only bridge to the page: a small typed API (`window.terminall`) |
| `src/shared` | what both sides agree on: channel names and API types |
| `src/renderer` | the page (React): the tab store (zustand), each terminal's xterm.js view, the components |

The page has no Node access. Only the main process starts shells; each one is the user's login shell, so
commands such as `claude` and `codex` are found even when the app is opened from Finder.
