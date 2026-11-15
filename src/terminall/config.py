"""Locations and timing settings shared across the app."""
from __future__ import annotations

import os

HOME = os.path.expanduser("~")
CLAUDE_DIR = os.path.join(HOME, ".claude")

HOUR = 3600

# Windows of history shown on screen
USAGE_WINDOW = 5 * HOUR            # "Last 5h" usage
FEED_WINDOW = 3 * HOUR             # live feed history
TOUCHED_DIRS_WINDOW = 48 * HOUR    # folders a session touched that still count as its repos
DEFAULT_HISTORY_HOURS = 24         # transcripts scanned for closed sessions and file edits

# How often slower sources are re-read (seconds); the main refresh runs every --interval
TRANSCRIPT_RESCAN = 10
DISK_RESCAN = 8
GIT_RESCAN = 10
TERMINAL_RESCAN = 2.5

# A message or command waiting for its second Enter expires after this many seconds
PENDING_SEND_TIMEOUT = 120

# Colour of plain terminals in the sessions table and the live feed
TERMINAL_COLOR = "#56d4dd"

# Claude Code's own scratch files are never shown as "edited files"
SCRATCH_PREFIXES = ("/private/tmp/claude-", "/tmp/claude-")
