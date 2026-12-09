# Contributing to terminALL

Thanks for your interest in terminALL. It is a macOS dashboard for Claude Code, Codex and Terminal.app
sessions, with a terminal interface (Textual) and a desktop window (pywebview). This guide explains how to
report a problem, suggest a change and open a pull request, and what we expect from everyone taking part.

- [Ways to contribute](#ways-to-contribute)
- [Community and behavior](#community-and-behavior)
- [Report a bug or suggest a feature](#report-a-bug-or-suggest-a-feature)
- [Set up and test locally](#set-up-and-test-locally)
- [Open a pull request](#open-a-pull-request)
- [Security and privacy](#security-and-privacy)
- [Useful links](#useful-links)

By contributing, you agree that your contribution is licensed under the project's [MIT License](LICENSE).

## Ways to contribute

- **Report a bug.** A clear report with steps to reproduce it is often the most useful contribution.
- **Fix a bug or add a test.** Good first contributions: they are small, easy to review and easy to check.
- **Improve the documentation.** For example a README section that is unclear, out of date or missing.
- **Suggest or build a feature.** Small, self-contained improvements can go straight to a pull request.
  For anything that changes how terminALL routes work to sessions, types into a terminal or runs agents in
  the background, open an issue first and agree on the approach before you write code. These parts act on
  your machine and are reviewed with extra care.

Questions and ideas that aren't a bug report yet are welcome in [Discussions](https://github.com/onderakbulutV/terminall/discussions).

## Community and behavior

terminALL is maintained in spare time, and everyone who takes part in its issues, discussions and pull
requests is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md) and help keep it a friendly place:

- Be respectful and patient. Assume good intent, and keep criticism about the work, never the person.
- Keep feedback specific and checkable: what you did, what happened, and how someone else can see it too.
- Stay on topic in an issue or pull request, and open a new one for a separate problem.
- Harassment, insults, discriminatory language and sharing someone else's private information are not
  accepted. The maintainer may edit or remove such comments, lock conversations and block accounts that
  repeat them.

If something in the project's spaces worries you, email the maintainer privately at
[onderakbulut13@gmail.com](mailto:onderakbulut13@gmail.com) instead of replying in public. Reports are kept
confidential.

## Report a bug or suggest a feature

Search the [existing issues](https://github.com/onderakbulutV/terminall/issues) first: your problem may already be reported or fixed.
Then open a [new issue](https://github.com/onderakbulutV/terminall/issues/new/choose) and choose **Bug report** or
**Feature request**, or **Accessibility barrier** for something that is hard to use with your setup: the
form asks for what is needed.

A bug report is easiest to act on when it includes:

- the terminALL release you installed, or the commit of your checkout (`git rev-parse --short HEAD`);
- your macOS and Python versions;
- whether it happens in the terminal dashboard (`./terminall`), the desktop window (`./terminall --app`) or
  both;
- the Claude Code or Codex version (`claude --version`, `codex --version`), if the problem involves one of them;
- what you expected, what happened instead, and the shortest steps that make it happen;
- the error output, if there is any, with personal details removed (see below).

For a feature, describe what you are trying to do, what gets in the way today and what you would like to
happen. A concrete situation helps more than a proposed solution.

**Keep your data private.** terminALL reads your session transcripts, terminal screens and shell history.
Before you paste output, screenshots or recordings into an issue, remove prompts, transcripts, terminal
history, API keys, file paths and names you don't want to publish. For screenshots and recordings, use the
made-up demo data instead: `./terminall --demo` or `./terminall --app --demo`.
[Privacy and local data](README.md#privacy-and-local-data) says what terminALL reads and sends.

## Set up and test locally

You need macOS with Terminal.app and Python 3.11 or later. [Node.js](https://nodejs.org/) is optional: it runs
the desktop page's JavaScript tests, which are skipped when it isn't installed.

Fork the repository, clone your fork, and from its root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pyflakes src tests      # lint: must print nothing
.venv/bin/python -m pytest -q               # every test, the JavaScript ones too when node is installed
```

To try your change, run it on the demo data. Nothing real is read, and nothing is typed into a terminal:

```sh
./terminall --demo            # terminal dashboard
./terminall --app --demo      # desktop window
```

The [README](README.md#project-structure) describes what each module does. A few rules keep terminALL safe
and testable; please follow them in your change:

- **One way to act on the machine.** Everything that types into a terminal, opens or closes a window, reads a
  screen or posts a notification goes through `TerminalGateway` (`src/terminall/system/terminal_app.py`).
- **Tests never touch a real terminal.** They use `FakeGateway` (`tests/conftest.py`), synthetic sessions
  under a temporary folder and fake agent runs. Don't add a test that reads your own transcripts or starts an
  installed agent.
- **Logic stays out of the interface.** `messaging.py`, `commands.py`, `agent/`, `timeline.py`, `library.py`
  and `viewmodel.py` contain no UI code. Both interfaces (`tui/` and `desktop/`) show what they return.
- **The desktop page has no build step.** It is plain ES modules in `src/terminall/desktop/web/`. Logic that
  can be tested without a browser goes into a DOM-free module such as `composer.js`, with a test in
  `tests/js/`. Every public method of `desktop/bridge.py` can be called by the page, so a new one must also be
  added to `test_only_the_page_calls_are_public` in `tests/test_bridge.py`.
- **Python 3.11 syntax.** CI tests the oldest and newest supported versions (3.11 and 3.14), so don't use
  syntax newer than 3.11.
- **Accessible by default.** New buttons, fields and views get a label a screen reader can announce and work
  with the keyboard, focus stays visible, no state is shown by color alone, and new animations follow Reduce
  motion. [ACCESSIBILITY.md](ACCESSIBILITY.md) explains these rules and the barriers we already know about.
- **Plain wording.** Text in the interface and in error messages is plain English for users, not developer
  jargon, and says what to do next.

A bug fix should come with a test that fails without the fix and passes with it.

## Open a pull request

1. Create a branch from `main` named for what it does: `feature/…`, `fix/…` or `docs/…`. Work on one change
   per branch.
2. Make one commit per feature or fix. Write the commit message as a single English sentence that says what
   the change does, for example `Keep the selected row when the sessions table is sorted again.` If someone
   co-wrote the change with you, you can credit them with a `Co-authored-by:` line; otherwise, please leave
   out trailer lines, so the history stays one sentence per change.
3. Run the lint and the tests above, and check the change on the demo data.
4. Open the pull request against `main`. The pull request template has these headings. In its description, say:
   - why the change is needed, and the issue it fixes if there is one;
   - what it changes for users;
   - which checks you ran and their result. If you couldn't run something (for example a manual check in the
     desktop window), say so.

   For a change you can see in the interface, add a screenshot or a short recording made with `--demo`.

GitHub Actions runs the lint and the tests on macOS with Python 3.11 and 3.14 for every pull request, and
also checks that the built package installs and starts. Every change needs the approval of the project
owner ([CODEOWNERS](.github/CODEOWNERS)), who may ask for changes before merging. Accepted pull requests
are merged into `main` with a rebase, so your commits keep their messages.

## Security and privacy

Please don't report a security problem in a public issue. Report it privately, as described in the
[security policy](SECURITY.md): open the **Security** tab of this repository and choose
**Report a vulnerability**.

Don't commit real transcripts, terminal output, paths, names or keys, including in tests, fixtures and
screenshots. Use the demo data or synthetic examples.

## Useful links

- [README](README.md): what terminALL does, how to install it, its settings and how it works.
- [Claude Code documentation](https://docs.anthropic.com/en/docs/claude-code) and
  [Codex CLI](https://github.com/openai/codex): the agents whose sessions terminALL shows.
- [Textual](https://textual.textualize.io/) (the terminal dashboard) and
  [pywebview](https://pywebview.flowrl.com/) (the desktop window).
- [GitHub's guide to pull requests](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests),
  if this is your first one.
