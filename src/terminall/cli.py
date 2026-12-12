"""Command-line entry point: the dashboard by default, or a one-off snapshot or report."""
from __future__ import annotations

import argparse
import os
import sys

from . import config


def main(argv: list[str] | None = None) -> None:
    # The config file is read first, so the options below default to its values
    pre = argparse.ArgumentParser(add_help=False)
    pre.add_argument("--config")
    known, _ = pre.parse_known_args(argv)
    warnings = config.load_file(known.config)

    ap = argparse.ArgumentParser(
        prog="terminall",
        description="terminALL: Claude Code sessions and terminals in one dashboard "
                    "(no API calls; sending works with Terminal.app)")
    ap.add_argument("--config", metavar="PATH", help=f"settings file (default {config.CONFIG_PATH})")
    ap.add_argument("--once", action="store_true", help="print a one-off text snapshot and exit")
    ap.add_argument("--json", action="store_true", help="one-off JSON snapshot")
    ap.add_argument("--report", nargs="?", const="today", metavar="DATE",
                    help="print a Markdown report of a day's work (today, or YYYY-MM-DD) and exit")
    ap.add_argument("--project", metavar="NAME",
                    help="with --report: report one project (its name or folder), with its Claude Code and Codex "
                         "sessions, failures, commits and open task cards")
    ap.add_argument("--all", action="store_true", help="--once/--json: include closed sessions")
    ap.add_argument("--hours", type=float, default=config.DEFAULT_HISTORY_HOURS,
                    help=f"hours of history to scan (default {config.DEFAULT_HISTORY_HOURS:g})")
    ap.add_argument("--interval", type=float, default=config.REFRESH_INTERVAL,
                    help=f"refresh interval in seconds (default {config.REFRESH_INTERVAL:g})")
    ap.add_argument("--no-notify", action="store_true", help="don't send macOS notifications")
    ap.add_argument("--app", action="store_true",
                    help="open the dashboard in its own window instead of the terminal (needs pywebview)")
    ap.add_argument("--demo", action="store_true",
                    help="show made-up sessions instead of yours (nothing is sent to a real terminal)")
    ap.add_argument("--print-zsh-integration", action="store_true",
                    help="print the zsh script that records your commands for the timeline, and exit "
                         "(see README: Shell history)")
    a = ap.parse_args(argv)
    if a.print_zsh_integration:
        from .shell import zsh_integration
        sys.stdout.write(zsh_integration())
        return
    notify_from_config = config.NOTIFY       # what the window's Settings start from, before --no-notify
    if a.no_notify:
        config.NOTIFY = False

    # Imported after the config file is applied, so module-level defaults see its values
    from .store import Store
    from .system.processes import own_tty
    from .system.terminal_app import TerminalGateway

    if a.demo and a.report:
        ap.error("--report reads your own sessions; it can't be combined with --demo")
    if a.project and not a.report:
        ap.error("--project goes with --report, e.g. --report today --project terminall")
    gateway = TerminalGateway()
    if a.report:
        from .report import print_report
        for w in warnings:
            print(f"terminall: {w}", file=sys.stderr)
        if a.project:
            from .desktop.settings import SETTINGS_PATH
            from .report import print_project_report
            sys.exit(print_project_report(gateway, a.report, a.project,
                                          os.path.join(os.path.dirname(SETTINGS_PATH), "agent-inbox.json")))
        sys.exit(print_report(gateway, a.report))
    if a.demo:
        from .demo import build_demo, remove_files_on_terminate
        store, gateway = build_demo()
        remove_files_on_terminate()
    else:
        from .codex.sessions import codex_home
        store = Store(gateway, recent_hours=a.hours, own_tty=own_tty(),
                      codex_home=codex_home() if config.CODEX else None)
    if a.once or a.json:
        from .snapshot import print_snapshot
        for w in warnings:
            print(f"terminall: {w}", file=sys.stderr)
        print_snapshot(store, a.json, a.all)
        return
    if a.app:
        # /restart in the window starts a fresh process and this one ends (see desktop/window.py)
        run_window(store, gateway, a.interval, warnings, demo=a.demo, notify=notify_from_config,
                   locked={"notifications.enabled": False} if a.no_notify else {}, relaunch=relaunch)
        if a.demo:
            from .demo import remove_demo_files
            remove_demo_files()
        return
    from .tui.app import TerminallApp   # Textual is only imported for the interactive dashboard
    app = TerminallApp(store, gateway, interval=a.interval, warnings=warnings)
    set_terminal_title(APP_TITLE)
    try:
        app.run()
    finally:
        set_terminal_title("")           # an empty title gives the tab its usual name back
    if app.restart_requested:
        # /restart: replace this process with a fresh one, same interpreter and arguments, same tab.
        # os.execv skips atexit, so clean up and flush first.
        if a.demo:
            from .demo import remove_demo_files
            remove_demo_files()
        sys.stdout.flush()
        sys.stderr.flush()
        argv = restart_argv()
        os.execv(argv[0], argv)


def run_window(store, gateway, interval: float, warnings: list[str], demo: bool = False,
               notify: bool = True, locked: dict | None = None, relaunch=None) -> bool:
    """The desktop window (--app). Returns True when /restart started a fresh copy. The demo keeps
    settings changes only until the window closes, so trying it never changes the saved ones.
    notify: the notifications switch from config.toml (before --no-notify). locked: settings the
    command line fixed for this run, which the window can't change but doesn't forget."""
    import importlib.util
    if importlib.util.find_spec("webview") is None:
        sys.exit("terminall: --app needs pywebview. Install it with: pip install 'terminall[app]'")
    from .desktop.settings import SETTINGS_PATH, config_values
    from .desktop.window import run
    base = config_values()
    base["notifications"]["enabled"] = notify
    return run(store, gateway, interval=interval, warnings=warnings, settings_path=None if demo else SETTINGS_PATH,
               config_base=base, locked=locked, demo=demo, relaunch=relaunch)


def relaunch() -> None:
    """Starts a fresh copy of this command (same interpreter, arguments, folder and environment) in its
    own session, so it outlives this process; its output goes where this one's does."""
    import subprocess
    sys.stdout.flush()
    sys.stderr.flush()
    subprocess.Popen(restart_argv(), stdin=subprocess.DEVNULL, start_new_session=True, close_fds=True)


def restart_argv() -> list[str]:
    """The command line this process was started with, interpreter options included (-m terminall,
    or the pipx entry point), for os.execv. Started by a clone's ./terminall launcher, it is the launcher
    again, with the same arguments: it installs what an update added to requirements.txt first."""
    args = sys.orig_argv[1:]
    launcher = os.environ.get("TERMINALL_LAUNCHER", "")
    if launcher and os.access(launcher, os.X_OK) and args[:2] == ["-m", "terminall"]:
        return [launcher, *args[2:]]
    return [sys.executable, *args]


APP_TITLE = "terminALL"


def set_terminal_title(title: str) -> None:
    """Names the window and tab (OSC 0, understood by Terminal.app and most terminals). Terminal.app
    still adds the running process after it ("terminALL — Python …") unless its profile's tab title
    settings leave the process out."""
    out = sys.__stdout__
    if out is not None and out.isatty():
        out.write(f"\033]0;{title}\007")
        out.flush()
