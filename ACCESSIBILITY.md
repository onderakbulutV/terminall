# Accessibility

terminALL shows your Claude Code and Codex sessions in one window, with terminals, chats and agents inside it.
We want everyone to be able to use it, including people who:

- use VoiceOver or another screen reader, a braille display or screen magnification;
- use only a keyboard;
- need larger text, more contrast or their own colors;
- are sensitive to motion.

This page describes what terminALL supports today, the barriers we know about and how to work around them,
and how to tell us about a barrier we don't know about yet.

## What terminALL supports

### Keyboard

- Most of terminALL can be used with the keyboard alone (see [Known barriers](#known-barriers) for the
  exceptions). **Settings › Keyboard shortcuts** lists every key, the README's
  [Keyboard shortcuts](README.md#keyboard-shortcuts) the main ones, and `⌘K` opens a command palette that
  reaches projects, sessions, terminals and actions.
- Tabs are reached with `⌘1` to `⌘9` and `⌘⇧]` / `⌘⇧[`. Everything you can do by dragging a tab can also be
  done from its right-click menu (**Open to the side**, **Show in the middle**) or with `⌥⌘B`.
- In a chat, `Enter` sends and `Shift+Enter` adds a new line. In the longer fields (a new agent, General Agent
  Chat, a reply to a session), `Enter` adds a new line and `⌘Enter` sends, so a long message can't be sent by
  accident. Input methods that compose characters, for example for Chinese or Japanese, work in every field.

### Text size, colors and themes

- **Settings › Appearance** has a dark, a dimmed and a light theme, a text size from 11 to 16 px, an accent
  color and the font used for data.
- A state is never shown by color alone: a session's status is also written in words (`working`, `input?`,
  `idle`) and has its own icon, and every message in the corner has an icon for its kind.

### Screen readers

- Buttons, fields and icon-only buttons have labels, the sessions table is a real table, and messages in the
  corner are announced as they appear (problems as alerts).
- A session running in a terminal can be followed as a chat (the chat button in its terminal's header): the
  same conversation as plain text, which reads much better than the terminal itself.
- `--report` prints a Markdown summary of a day's work and `--json` the sessions, both as plain text (see the
  README's [Command line](README.md#command-line)).

### Motion

Spinners stop, and the dictation level stays still, when **Reduce motion** is turned on in macOS's
Accessibility settings.

## Known barriers

These are barriers we know about, with workarounds where we have them.

- **We haven't tested terminALL with VoiceOver yet.** The labels above were added while building the app, but
  nobody has checked how the whole window reads with a screen reader. If you use one, we'd like to hear what
  works and what doesn't.
- **Terminals are hard to follow with a screen reader.** A terminal redraws parts of its screen as programs
  write to it. For a Claude Code or Codex session, follow it as a chat instead (see above).
- **Two things can only be done with a mouse or trackpad:** changing the order of the tabs, and changing the
  width of the side panel.
- **terminALL is only available in English.** Dictation also understands Turkish.

## Supported environments

- macOS on Apple silicon. terminALL's window is built with [Electron](https://www.electronjs.org/), so it
  behaves like a web page in Chromium for assistive technology.
- Sessions running in Terminal.app or another app are shown and can be read; to answer or type into one,
  continue it in terminALL (right-click it in the sidebar).

terminALL hasn't been audited for accessibility, and we don't claim that it conforms to a standard. We use
the [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/) at level AA as the
target for the window.

## Reporting a barrier

If something in terminALL is hard or impossible for you to use, please tell us. You don't need to tell us
about any disability.

[Open an accessibility issue](https://github.com/onderakbulutV/terminall/issues/new?template=accessibility.yml)
and include as much of this as you can:

- what you were trying to do, and what happened instead;
- where in the app it happened (the overview, a terminal, a chat, an agent, Settings…);
- your terminALL release or commit, and your macOS version;
- any assistive technology you use, such as VoiceOver, Zoom or a switch, and any macOS accessibility settings
  you have turned on.

Please don't include personal details from your sessions. If you'd rather not report it in public, email
the maintainer at [onderakbulut13@gmail.com](mailto:onderakbulut13@gmail.com).

### What happens next

- The issue gets the `accessibility` label, so these issues are easy to find.
- If we need more details, we'll ask in the issue. If we know a workaround, we'll share it there and, if it
  helps others, add it to this page.
- terminALL is maintained in spare time, so we can't promise when a fix will ship. A pull request that fixes
  the issue links to it, so you can follow progress there.

## How we work on accessibility

Our priorities:

- **Keyboard first.** Everything terminALL does should be reachable without a mouse.
- **Meaning without color.** Color and symbols add meaning but are never the only way to show it.
- **Readable text.** Text should be readable on every theme, at least 14 px by default, and its size should
  follow your settings.
- **Less motion.** Animation should follow Reduce motion.
- **Plain text when you need it.** The information on screen should also be available as plain text.

### What we expect from contributors

- Give every new button, field and view a label a screen reader can announce, and make it reachable with the
  keyboard.
- Show keyboard focus clearly, and don't remove a focus outline without putting something as visible in its
  place.
- Never show a state with color alone.
- Make new animations follow Reduce motion (`motion-reduce:` in the classes, or `prefers-reduced-motion` in
  CSS).
- For a change you can see, say in the pull request how you checked it with the keyboard.

[CONTRIBUTING.md](CONTRIBUTING.md) describes how to set up terminALL and open a pull request.

### Ownership

The maintainer looks after terminALL and this page, and updates it when a barrier is fixed or a new one is
found.

Last reviewed: December 2026.

## Feedback on this page

If something here is wrong, unclear or missing, [open an issue](https://github.com/onderakbulutV/terminall/issues/new/choose).
To report a barrier in terminALL itself, see [Reporting a barrier](#reporting-a-barrier).
