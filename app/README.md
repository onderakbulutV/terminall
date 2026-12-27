# How terminALL is built

terminALL is a macOS app built with Electron, TypeScript and React (zustand for state, Tailwind CSS for
styling). This page is for working on it; the [README](../README.md) says what it does and how to install it.

## Develop

```sh
cd app
npm install          # also builds node-pty for Electron
npm run dev          # the app with live reload
npm run demo         # the same on made-up data (see Demo mode)
npm test             # vitest
npm run typecheck
npm run dist         # an arm64 .dmg in app/dist (terminALL-<version>-arm64.dmg)
```

### Signing and notarizing

`npm run dist` signs the app when the keychain holds a **Developer ID Application** certificate, with the hardened
runtime and the entitlements in `build/entitlements.mac*.plist` (`build/sign.cjs` names the certificate by its
hash). Without a certificate the app is built unsigned. To have Apple notarize it too, save the notary credentials
in the keychain once and name that profile when you build:

```sh
xcrun notarytool store-credentials terminall-notary --apple-id <Apple ID> --team-id <Team ID>
APPLE_KEYCHAIN_PROFILE=terminall-notary npm run dist
```

If the build stops while it waits for Apple (`The request timed out`), the submission goes on. Wait for it with
`xcrun notarytool wait <id> --keychain-profile terminall-notary`, then staple the ticket to
`dist/mac-arm64/terminALL.app` with `xcrun stapler staple` and build the disk image from that app with
`npx electron-builder --mac --arm64 --prepackaged <copy of the app>`.

## Demo mode

`npm run demo` (or `TERMINALL_DEMO=1 npm run dev`, or the built app started with `--demo`) opens the app on
made-up data only, for screenshots and manual checks: three Claude Code sessions and a Codex one in three
projects, with their costs, feed, commits and a question on screen. The demo writes them as real files into a
new temporary folder that stands in for the home folder (`.claude`, `.codex`, `terminall-demo/` with small git
repositories, and `.config/terminall` for the settings, library and tags), and the dashboard reads only that
folder: its sessions' processes and screens are made up, so ps and lsof are never asked about yours. It posts no
notifications, signs no agent in or out, and its terminals run nothing: a made-up prompt takes what is typed, and
`claude` or `codex`, new or continuing one of the demo's sessions, plays a short scripted session (`src/core/demo/terminal.ts`). The folder
is removed when the app quits; when the app is killed first (Ctrl-C in the terminal that runs `npm run demo`
sends the signal twice), the next demo removes it. The window's own storage goes to
`~/Library/Application Support/terminALL Demo`, apart from the real app's. The data is in `src/core/demo`.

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
| `src/main` | the main process: the window, the menu, the terminals (`TerminalService` keeps each shell by id), the chats (`chat/`, through the agents' drivers) and the files kept between runs |
| `src/core` | the dashboard's thread: reading Claude Code's and Codex's sessions, the timeline, git, the Library, the agents, each agent's driver (`drivers/`), and the demo's made-up world. No Electron and no UI |
| `src/preload` | the only bridge to the page: a small typed API (`window.terminall`) |
| `src/shared` | what both sides agree on: channel names, API types, and plain helpers such as `problems.ts` (how an error reads) |
| `src/renderer` | the page (React): the stores (zustand), the panes and the side panel, each terminal's xterm.js view, the chats, the agents, Settings, and `feedback/` (every message the window shows) |

The page has no Node access. Only the main process starts shells; each one is the user's login shell, so
commands such as `claude` and `codex` are found even when the app is opened from Finder.

## Agents

Every agent is reached through terminALL's agent protocol (`src/shared/agentHost.ts`). A driver
(`src/core/drivers/`) speaks one agent's own interface, Claude Code's SDK or `codex app-server`, and reports plain,
versioned events: the session, replies, tool calls, permission requests with the action they ask for, and the end of
each turn with its answer. Chats (`src/main/chat/`) and agents' background steps (`src/core/agent/runs/`) use the same
drivers; a background step also keeps the agent's processes in hand and words its approvals for auto mode's safety
check. `src/core/drivers/drivers.test.ts` runs the same checks on every driver: a new agent is a new driver that passes
them. Each agent runs from the user's own copy when that is new enough (`src/core/agent/ownCli.ts`), else from one the
app downloads when the user clicks Install (`src/main/agentClis.ts`), signed in with the user's own subscription
(Settings › Providers). `src/core/agent/agentPackages.ts` names the version, address and checksum of each download;
a test keeps them the same as `package-lock.json`, so change both together.
