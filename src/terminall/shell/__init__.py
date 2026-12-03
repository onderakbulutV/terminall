"""terminALL's zsh integration: the hook script users source (terminall.zsh) and the reader of the
command records it writes (history.py)."""
from __future__ import annotations

import os
from importlib import resources

ENV_DIR = "TERMINALL_HISTORY_DIR"     # overrides the folder, in the script and here alike


def history_dir() -> str:
    """Where terminall.zsh writes its records (the same rule as the script)."""
    state = os.environ.get("XDG_STATE_HOME") or os.path.join(os.path.expanduser("~"), ".local", "state")
    return os.environ.get(ENV_DIR) or os.path.join(state, "terminall", "shell")


def zsh_integration() -> str:
    """The packaged hook script, for `terminall --print-zsh-integration`."""
    return resources.files(__package__).joinpath("terminall.zsh").read_text(encoding="utf-8")
