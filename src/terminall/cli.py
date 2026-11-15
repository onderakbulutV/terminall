"""Command-line entry point: the dashboard by default, or a one-off snapshot."""
from __future__ import annotations

import argparse

from . import config
from .snapshot import print_snapshot
from .store import Store
from .system.processes import own_tty
from .system.terminal_app import TerminalGateway


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(
        prog="terminall",
        description="terminALL: Claude Code sessions and terminals in one dashboard "
                    "(no API calls; sending works with Terminal.app)")
    ap.add_argument("--once", action="store_true", help="print a one-off text snapshot and exit")
    ap.add_argument("--json", action="store_true", help="one-off JSON snapshot")
    ap.add_argument("--all", action="store_true", help="--once/--json: include closed sessions")
    ap.add_argument("--hours", type=float, default=config.DEFAULT_HISTORY_HOURS,
                    help="hours of history to scan (default 24)")
    ap.add_argument("--interval", type=float, default=1.0, help="refresh interval in seconds (default 1.0)")
    a = ap.parse_args(argv)

    gateway = TerminalGateway()
    store = Store(gateway, recent_hours=a.hours, own_tty=own_tty())
    if a.once or a.json:
        print_snapshot(store, a.json, a.all)
        return
    from .tui.app import TerminallApp   # Textual is only imported for the interactive dashboard
    TerminallApp(store, gateway, interval=a.interval).run()
