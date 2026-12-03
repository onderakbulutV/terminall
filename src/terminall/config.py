"""Locations and settings shared across the app.

The values below are the defaults. A TOML file (~/.config/terminall/config.toml, or --config PATH) can
override the ones listed in SETTINGS; `load_file` applies it once at startup, before the dashboard is
built. Code reads these as `config.NAME` at use time, so an override reaches every module."""
from __future__ import annotations

import os
import re
import tomllib

HOME = os.path.expanduser("~")
CLAUDE_DIR = os.path.join(HOME, ".claude")
CONFIG_PATH = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(HOME, ".config"),
                           "terminall", "config.toml")

HOUR = 3600

# Windows of history shown on screen
USAGE_WINDOW = 5 * HOUR            # length of a plan usage window (the header estimates the current one)
FEED_WINDOW = 3 * HOUR             # live feed history
TOUCHED_DIRS_WINDOW = 48 * HOUR    # folders a session touched that still count as its repos
REPLIES_SHOWN = 12                 # messages in a session's replies view
DEFAULT_HISTORY_HOURS = 24         # transcripts scanned for closed sessions and file edits
REFRESH_INTERVAL = 1.0             # seconds between refreshes of the dashboard

# How often slower sources are re-read (seconds); the main refresh runs every REFRESH_INTERVAL
TRANSCRIPT_RESCAN = 10
DISK_RESCAN = 8
GIT_RESCAN = 10
TERMINAL_RESCAN = 2.5
QUESTION_RESCAN = 2.0             # seconds between reads of the screens of sessions waiting for an answer

# A message or command waiting for its second Enter expires after this many seconds
PENDING_SEND_TIMEOUT = 120

# macOS notifications (sent through Notification Center; nothing leaves the machine)
NOTIFY = True                      # master switch
NOTIFY_INPUT = True                # a session asks a question or for a permission
NOTIFY_FINISHED = True             # a session finished working
NOTIFY_STUCK = True                # a working session went quiet (see STUCK_MINUTES)
NOTIFY_MIN_WORK = 20               # seconds: shorter turns don't notify "finished"
NOTIFY_SOUND = "Glass"             # a sound from /System/Library/Sounds; "" for silent

# Warnings in the sessions table
STUCK_MINUTES = 10                 # working but nothing written to the transcript for this long
CONTEXT_WARN_PERCENT = 70          # context usage shown in yellow from here…
CONTEXT_ALERT_PERCENT = 85         # …and in red from here
CODEX = True                       # also show OpenAI Codex sessions (from ~/.codex, or $CODEX_HOME)
SHELL_HISTORY = False              # read the command records of zsh shells that source terminall.zsh
CONTEXT_WINDOW = 0                 # tokens; 0 = guess from the model and Claude Code's settings
FORMAT_GRACE = 60                  # seconds a file-format problem must last before the dashboard warns

# Colour of plain terminals in the sessions table and the live feed, and the session palette
TERMINAL_COLOR = "#56d4dd"
SESSION_COLORS = ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"]

# Claude Code's own scratch files are never shown as "edited files"
SCRATCH_PREFIXES = ("/private/tmp/claude-", "/tmp/claude-")


# ---------------------------------------------------------------------------- the config file
_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _number(lo: float, hi: float):
    def check(v):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise ValueError(f"expected a number from {lo:g} to {hi:g}")
        return v
    check.bounds = (lo, hi)          # read by the window's Settings, so its fields use the same limits
    return check


def _bool(v):
    if not isinstance(v, bool):
        raise ValueError("expected true or false")
    return v


def _str(v):
    if not isinstance(v, str):
        raise ValueError("expected a string")
    return v


def _color(v):
    if not isinstance(v, str) or not _COLOR_RE.match(v):
        raise ValueError('expected a colour like "#56d4dd"')
    return v


def _colors(v):
    if not isinstance(v, list) or not v:
        raise ValueError('expected a list of colours like ["#f778ba", "#79c0ff"]')
    return [_color(c) for c in v]


# [section] key -> (config attribute, validator)
SETTINGS = {
    "dashboard": {
        "interval": ("REFRESH_INTERVAL", _number(0.2, 60)),
        "history_hours": ("DEFAULT_HISTORY_HOURS", _number(1, 24 * 30)),
    },
    "notifications": {
        "enabled": ("NOTIFY", _bool),
        "input": ("NOTIFY_INPUT", _bool),
        "finished": ("NOTIFY_FINISHED", _bool),
        "stuck": ("NOTIFY_STUCK", _bool),
        "min_working_seconds": ("NOTIFY_MIN_WORK", _number(0, 24 * HOUR)),
        "sound": ("NOTIFY_SOUND", _str),
    },
    "alerts": {
        "stuck_minutes": ("STUCK_MINUTES", _number(1, 24 * 60)),
        "context_warn_percent": ("CONTEXT_WARN_PERCENT", _number(1, 100)),
        "context_alert_percent": ("CONTEXT_ALERT_PERCENT", _number(1, 100)),
        "context_window": ("CONTEXT_WINDOW", _number(0, 100_000_000)),
    },
    "codex": {
        "enabled": ("CODEX", _bool),
    },
    "shell_history": {
        "enabled": ("SHELL_HISTORY", _bool),
    },
    "colors": {
        "terminal": ("TERMINAL_COLOR", _color),
        "sessions": ("SESSION_COLORS", _colors),
    },
}


def load_file(path: str | None = None) -> list[str]:
    """Applies a TOML config file and returns warnings (never raises). A missing file at the default
    location is normal; a missing file given explicitly, a bad value or an unknown key is reported."""
    explicit = path is not None
    path = os.path.expanduser(path) if path else CONFIG_PATH
    if not os.path.exists(path):
        return [f"Config file not found: {path}"] if explicit else []
    try:
        with open(path, "rb") as fh:
            data = tomllib.load(fh)
    except (OSError, ValueError) as e:
        return [f"Ignoring {path}: {e}"]
    warnings = []
    for section, values in data.items():
        if section == "prices":
            warnings += _load_prices(values)
            continue
        known = SETTINGS.get(section)
        if known is None or not isinstance(values, dict):
            warnings.append(f"{path}: unknown section [{section}]")
            continue
        for key, value in values.items():
            if key not in known:
                warnings.append(f"{path}: unknown setting {section}.{key}")
                continue
            attr, check = known[key]
            try:
                globals()[attr] = check(value)
            except ValueError as e:
                warnings.append(f"{path}: {section}.{key}: {e} — kept the default")
    return warnings


def _load_prices(values) -> list[str]:
    from .claude import pricing   # imported here: pricing must not depend on the config file at import time
    if not isinstance(values, dict):
        return ["[prices] must map model names to [input, output, cache_read] in $ per million tokens"]
    warnings = []
    for model, p in values.items():
        if (isinstance(p, list) and len(p) == 3
                and all(isinstance(x, (int, float)) and not isinstance(x, bool) and x >= 0 for x in p)):
            pricing.set_price(model, tuple(float(x) for x in p))
        else:
            warnings.append(f"prices.{model}: expected [input, output, cache_read] in $ per million tokens")
    return warnings
