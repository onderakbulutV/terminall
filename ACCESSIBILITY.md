# Accessibility

terminALL shows your Claude Code, Codex and Terminal.app sessions in one place, in a terminal dashboard and
in a desktop window. We want everyone to be able to use it, including people who:

- use VoiceOver or another screen reader, a braille display or screen magnification;
- use only a keyboard;
- need larger text, more contrast or their own colors;
- are sensitive to motion.

This page describes what terminALL supports today, the barriers we know about and how to work around them,
and how to tell us about a barrier we don't know about yet.

## What terminALL supports

### Keyboard

- Almost everything in both interfaces can be done with the keyboard alone (see
  [Known barriers](#known-barriers) for the exceptions). Every key is listed in the README's
  [Keys](README.md#keys) section. In the desktop window, **Settings › Keyboard shortcuts** lists every key by
  where it works, and `⌘K` opens a command palette that reaches projects, sessions, terminals and actions.
- In the desktop window's longer text fields (General Agent Chat and the reply field under a session's
  history), `Enter` adds a new line and `⌘Enter` sends, so a message can't be sent by accident. Input methods
  that compose characters, for example for Chinese or Japanese, work in these fields.

### Text size, colors and themes

- **Desktop window:** **Settings › Appearance** has a dark, a dimmed and a light theme, a text size from
  11 to 16 px, an accent color and the font used for data. On the light theme, session colors are darkened
  so they stay readable.
- **Terminal dashboard:** it uses your terminal's font and size, so Terminal.app's own settings
  (`⌘+` and `⌘-`, or a profile) apply. Set the `NO_COLOR` environment variable to any value to show the
  dashboard in shades of grey: `NO_COLOR=1 ./terminall`.
- A session's state is never shown by color alone: the **Status** column says it in words (`working`,
  `input?`, `idle`), and the terminal dashboard also uses a different symbol for each.

### Screen readers

- In the desktop window, buttons and fields have labels, the sessions table is a real table, views open as
  labelled dialogs, and notices and messages under the message field are announced as they appear.
- `./terminall --once` prints a plain-text snapshot of your sessions, without colors or a redrawn screen, and
  `./terminall --report` prints a Markdown summary of a day's work. Both can be read with a screen reader or
  saved to a file.

### Motion

The desktop window turns off its switch and panel-moving animations when **Reduce motion** is turned on in
macOS's Accessibility settings.

## Known barriers

These are barriers we know about, with workarounds where we have them.

- **We haven't tested terminALL with VoiceOver yet.** The labels above were added while building the window,
  but nobody has checked how the whole window reads with a screen reader. If you use one, we'd like to hear
  what works and what doesn't.
- **The terminal dashboard is hard to follow with a screen reader.** Like most full-screen terminal programs,
  it redraws parts of the screen every few seconds, and screen readers don't follow these changes well. Use
  `./terminall --once` for a plain-text snapshot, or the desktop window.
- **Some animations ignore Reduce motion.** In the desktop window, the status dot of a working session
  pulses and new live-feed lines fade from a highlight even when Reduce motion is on. In the terminal
  dashboard, a working session shows a spinner, and there is no setting to turn it off.
- **Keyboard focus is hard to see in some text fields.** In the desktop window, the message and command
  fields show focus only by a change of border color, and the search fields of the command palette and the
  timeline show only the text cursor.
- **Two lists can only be used with a mouse or trackpad.** In the desktop window, you can't choose a preset
  in the project presets list (`p`), or a file in the Compare view (`c`), with the keyboard.
- **terminALL is only available in English.**

## Supported environments

- macOS with Terminal.app, and Python 3.11 or later. terminALL reads Terminal.app's windows, so other
  terminal apps aren't supported.
- The desktop window runs in WebKit, the engine Safari uses, through
  [pywebview](https://pywebview.flowrl.com/).
- The terminal dashboard runs in Terminal.app and is built with [Textual](https://textual.textualize.io/).

terminALL hasn't been audited for accessibility, and we don't claim that it conforms to a standard. We use
the [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/) at level AA as the
target for the desktop window, which is a web page.

## Reporting a barrier

If something in terminALL is hard or impossible for you to use, please tell us. You don't need to tell us
about any disability.

[Open an accessibility issue](https://github.com/onderakbulutV/terminall/issues/new?template=accessibility.yml)
and include as much of this as you can:

- what you were trying to do, and what happened instead;
- whether it happened in the terminal dashboard, the desktop window or both;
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
- **Readable text.** Text should be readable on every theme, and its size should follow your settings.
- **Less motion.** Animation should follow Reduce motion.
- **Plain text when you need it.** The information on screen should also be available as plain text.

### What we expect from contributors

- Give every new button, field and view in the desktop window a label a screen reader can announce, and make
  it reachable with the keyboard.
- Show keyboard focus clearly, and don't remove a focus outline without putting something as visible in its
  place.
- Never show a state with color alone.
- Make new animations follow Reduce motion (`prefers-reduced-motion` in the window's CSS).
- For a change you can see, say in the pull request how you checked it with the keyboard.

[CONTRIBUTING.md](CONTRIBUTING.md) describes how to set up terminALL and open a pull request.

### Ownership

The maintainer looks after terminALL and this page, and updates it when a barrier is fixed or a new one is
found.

Last reviewed: December 2026.

## Feedback on this page

If something here is wrong, unclear or missing, [open an issue](https://github.com/onderakbulutV/terminall/issues/new/choose).
To report a barrier in terminALL itself, see [Reporting a barrier](#reporting-a-barrier).
