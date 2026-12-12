"""The desktop window's own settings: where the panels sit, which table columns are hidden, how it
looks (theme, accent colour, text size, data font), voice input (its language, and whether the
microphone key toggles or is held), and changes to the notification and alert settings of config.toml.

They live in a JSON file next to config.toml (desktop.json) and are changed from the window's
Settings. Everything read from the file or sent by the page goes through `clean`, which keeps only
known keys with valid values, so a hand-edited or broken file can't break the window: bad parts fall
back to the defaults."""
from __future__ import annotations

import json
import os
import re
import tempfile

from .. import config, viewmodel
from .voice import LOCALES as VOICE_LOCALES

SETTINGS_PATH = os.path.join(os.path.dirname(config.CONFIG_PATH), "desktop.json")
VERSION = 1

# The dashboard is a grid of GRID_COLUMNS × GRID_ROWS cells; each panel covers a rectangle of them.
GRID_COLUMNS = 12
GRID_ROWS = 12
MIN_WIDTH = 2
MIN_HEIGHT = 2

PANELS = ("sessions", "details", "files", "feed", "commits")
DEFAULT_LAYOUT = [
    {"id": "sessions", "x": 0, "y": 0, "w": 12, "h": 3},
    {"id": "details", "x": 0, "y": 3, "w": 6, "h": 5},
    {"id": "files", "x": 6, "y": 3, "w": 6, "h": 5},
    {"id": "feed", "x": 0, "y": 8, "w": 6, "h": 4},
    {"id": "commits", "x": 6, "y": 8, "w": 6, "h": 4},
]
# Appearance. Fonts are names from an allow-list, never free text, because they end up in CSS.
THEMES = ("dark", "dimmed", "light")
DATA_FONTS = ("SF Mono", "Menlo", "Monaco", "Courier New")
FONT_SIZES = (11.0, 16.0)
DEFAULT_APPEARANCE = {"theme": "dark", "accent": "", "font_size": 12.5, "data_font": "SF Mono"}
# General Agent Chat: off until turned on; the API key itself is in the Keychain, never in this file
AGENT_PROVIDERS = ("fake", "claude-code", "codex", "anthropic")
AGENT_MODELS = ("claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5")
# added to every prompt the agent sends (one line; the user can change or clear it in Settings › Agent)
DEFAULT_RULES = ("When you commit, write each commit message as a single English sentence, add no Co-Authored-By "
                 "or other trailer lines, and make a separate commit for each feature. Create a new branch for each "
                 "development or new feature and do the work there, never directly on main.")
# earlier defaults: a saved copy of one of these was never edited, so it moves to the current default
OLD_DEFAULT_RULES = ("When you commit, write each commit message as a single English sentence, add no "
                     "Co-Authored-By or other trailer lines, and make a separate commit for each feature.",)
DEFAULT_AGENT = {"enabled": False, "provider": "fake", "model": "claude-opus-5-5", "instructions": "",
                 "rules": DEFAULT_RULES, "language": "English"}
DRAFT_LANGUAGES = ("English", "Turkish", "German", "French", "Spanish", "same")
# Voice input: the language dictated in, and how the microphone key works ("toggle": press to start and
# again to stop; "push": listens while it is held)
VOICE_MODES = ("toggle", "push")
DEFAULT_VOICE = {"voice_locale": "en-US", "voice_mode": "toggle"}
MAX_INSTRUCTIONS = 2000
MAX_RULES = 600
_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

# Tables whose columns can be hidden, with their column ids
TABLE_COLUMNS = {
    "sessions": [c[0] for c in viewmodel.SESSION_COLUMNS],
    "files": [c[0] for c in viewmodel.FILE_COLUMNS],
    "commits": [c[0] for c in viewmodel.COMMIT_COLUMNS],
}


# Notifications and alerts. Their values come from config.toml (or terminALL's defaults); the window
# saves only what was changed in its Settings, under "overrides", so a later edit of config.toml still
# applies to everything left alone. Checked with the same rules as config.toml (config.SETTINGS).
# section -> [(key, label, help, unit)]
OVERRIDE_OPTIONS = {
    "notifications": [
        ("enabled", "Notifications", "macOS notifications when a session needs you", ""),
        ("input", "Asks you something", "A session asks a question or for a permission", ""),
        ("finished", "Finished working", "A session finished its turn", ""),
        ("stuck", "Went quiet", "A working session wrote nothing for a while (Alerts › Stuck after)", ""),
        ("min_working_seconds", "Shortest turn", "Turns shorter than this don't notify “finished”", "s"),
        ("sound", "Sound", "Played with each notification", ""),
    ],
    "alerts": [
        ("stuck_minutes", "Stuck after", "Working with nothing written for this long counts as stuck", "min"),
        ("context_warn_percent", "Context warning", "Context usage turns yellow from here…", "%"),
        ("context_alert_percent", "Context alert", "…and red from here", "%"),
        ("context_window", "Context window", "In tokens; 0 guesses it from the model and Claude Code's settings",
         "tokens"),
    ],
}
SOUNDS_DIR = "/System/Library/Sounds"
_SOUND_RE = re.compile(r"^[\w .-]{0,64}$")


def defaults() -> dict:
    return {"version": VERSION, "layout": [dict(p) for p in DEFAULT_LAYOUT],
            "hidden_columns": {table: [] for table in TABLE_COLUMNS}, "appearance": dict(DEFAULT_APPEARANCE),
            "overrides": {section: {} for section in OVERRIDE_OPTIONS}, "agent": dict(DEFAULT_AGENT),
            **DEFAULT_VOICE}


def clean(data) -> tuple[dict, list[str]]:
    """Valid settings built from `data`, and what had to be dropped. Never raises."""
    out, problems = defaults(), []
    if not isinstance(data, dict):
        return out, ["settings are not an object — using the defaults"]
    if "layout" in data:
        out["layout"], dropped = clean_layout(data["layout"])
        problems += dropped
    if "hidden_columns" in data:
        out["hidden_columns"], dropped = clean_hidden_columns(data["hidden_columns"])
        problems += dropped
    if "appearance" in data:
        out["appearance"], dropped = clean_appearance(data["appearance"])
        problems += dropped
    if "overrides" in data:
        out["overrides"], dropped = clean_overrides(data["overrides"])
        problems += dropped
    if "agent" in data:
        out["agent"], dropped = clean_agent(data["agent"])
        problems += dropped
    for key, allowed in (("voice_locale", VOICE_LOCALES), ("voice_mode", VOICE_MODES)):
        if key not in data:
            continue
        if isinstance(data[key], str) and data[key] in allowed:
            out[key] = data[key]
        else:
            problems.append(f"{key}: {str(data[key])[:40]!r} isn't allowed — using {DEFAULT_VOICE[key]}")
    return out, problems


def clean_agent(value) -> tuple[dict, list[str]]:
    out = dict(DEFAULT_AGENT)
    if not isinstance(value, dict):
        return out, ["agent is not an object — General Agent Chat stays off"]
    problems = []
    if isinstance(value.get("enabled"), bool):
        out["enabled"] = value["enabled"]
    if value.get("provider") in AGENT_PROVIDERS:
        out["provider"] = value["provider"]
    elif "provider" in value:
        problems.append("agent.provider: unknown provider — using the built-in splitter")
    if value.get("model") in AGENT_MODELS:
        out["model"] = value["model"]
    elif "model" in value:
        problems.append(f"agent.model: unknown model — using {DEFAULT_AGENT['model']}")
    if isinstance(value.get("instructions"), str):
        text = value["instructions"].replace("\r", "").strip()
        out["instructions"] = text[:MAX_INSTRUCTIONS]
        if len(text) > MAX_INSTRUCTIONS:
            problems.append(f"agent.instructions: cut to {MAX_INSTRUCTIONS} characters")
    elif "instructions" in value:
        problems.append("agent.instructions: not text — left empty")
    if isinstance(value.get("rules"), str):
        text = " ".join(value["rules"].split())          # typed as one line
        out["rules"] = DEFAULT_RULES if text in OLD_DEFAULT_RULES else text[:MAX_RULES]
        if len(text) > MAX_RULES:
            problems.append(f"agent.rules: cut to {MAX_RULES} characters")
    elif "rules" in value:
        problems.append("agent.rules: not text — using the default")
    if value.get("language") in DRAFT_LANGUAGES:
        out["language"] = value["language"]
    elif "language" in value:
        problems.append("agent.language: unknown language — drafting in English")
    return out, problems


def clean_overrides(value) -> tuple[dict, list[str]]:
    """Known notification and alert settings with values config.toml would accept."""
    out = {section: {} for section in OVERRIDE_OPTIONS}
    if not isinstance(value, dict):
        return out, ["overrides is not an object — using config.toml's values"]
    problems = []
    for section, values in value.items():
        known = {key for key, *_ in OVERRIDE_OPTIONS.get(section, ())}
        if not known or not isinstance(values, dict):
            problems.append(f"overrides: ignored {str(section)[:40]!r}")
            continue
        for key, v in values.items():
            if key not in known:
                problems.append(f"overrides: unknown setting {section}.{str(key)[:40]}")
                continue
            try:
                v = config.SETTINGS[section][key][1](v)
                if key == "sound" and not _SOUND_RE.match(v):
                    raise ValueError("expected the name of a sound")
            except ValueError as e:
                problems.append(f"{section}.{key}: {e} — kept config.toml's value")
                continue
            out[section][key] = v
    return out, problems


def config_values() -> dict:
    """The notification and alert settings as they are now. Taken once at startup, after config.toml
    and before the command line's flags, as the values the window's changes are measured from."""
    return {section: {key: getattr(config, config.SETTINGS[section][key][0]) for key, *_ in opts}
            for section, opts in OVERRIDE_OPTIONS.items()}


def prune(overrides: dict, base: dict) -> dict:
    """Overrides without the ones equal to `base`: a value set back to config.toml's isn't kept."""
    def same(a, b):
        return a == b and isinstance(a, bool) == isinstance(b, bool)      # True == 1, but not the same setting
    return {section: {k: v for k, v in values.items() if not same(v, base[section].get(k))}
            for section, values in overrides.items()}


def apply_overrides(base: dict, overrides: dict, locked: dict | None = None) -> None:
    """Sets the config values: `base`, changed by `overrides`. `locked` maps "section.key" to a value
    the command line set for this run (--no-notify), which wins over both; the saved override stays."""
    locked = locked or {}
    for section, opts in OVERRIDE_OPTIONS.items():
        for key, *_ in opts:
            name = f"{section}.{key}"
            value = locked[name] if name in locked else overrides.get(section, {}).get(key, base[section][key])
            setattr(config, config.SETTINGS[section][key][0], value)


def sounds() -> list[str]:
    """The system's notification sounds, by name."""
    try:
        names = os.listdir(SOUNDS_DIR)
    except OSError:
        return []
    return sorted(os.path.splitext(n)[0] for n in names if n.endswith(".aiff") and _SOUND_RE.match(n))


def describe_options(base: dict, locked: dict | None = None) -> dict:
    """What the page needs to draw the notification and alert settings."""
    locked = locked or {}
    out = {}
    for section, opts in OVERRIDE_OPTIONS.items():
        rows = []
        for key, label, help_text, unit in opts:
            check = config.SETTINGS[section][key][1]
            bounds = getattr(check, "bounds", None)
            kind = "sound" if key == "sound" else "number" if bounds else "bool"
            rows.append({"key": key, "label": label, "help": help_text, "unit": unit, "kind": kind,
                         "min": bounds[0] if bounds else None, "max": bounds[1] if bounds else None,
                         "base": base[section][key], "locked": f"{section}.{key}" in locked,
                         "lockedValue": locked.get(f"{section}.{key}")})
        out[section] = rows
    return out


def clean_appearance(value) -> tuple[dict, list[str]]:
    """Theme, accent colour ("" = the theme's own), text size and data font; bad values keep the default."""
    out = dict(DEFAULT_APPEARANCE)
    if not isinstance(value, dict):
        return out, ["appearance is not an object — using the default look"]
    problems = []
    checks = {
        "theme": lambda v: v in THEMES,
        "accent": lambda v: v == "" or (isinstance(v, str) and bool(_COLOR_RE.match(v))),
        "font_size": lambda v: (isinstance(v, (int, float)) and not isinstance(v, bool)
                                and FONT_SIZES[0] <= v <= FONT_SIZES[1]),
        "data_font": lambda v: v in DATA_FONTS,
    }
    for key, v in value.items():
        check = checks.get(key)
        if check is None:
            problems.append(f"appearance: unknown setting {str(key)[:40]!r}")
        elif not check(v):
            problems.append(f"appearance: {key} {str(v)[:40]!r} isn't allowed — kept the default")
        else:
            out[key] = float(v) if key == "font_size" else v
    return out, problems


def clean_layout(layout) -> tuple[list[dict], list[str]]:
    """Panels that are known, inside the grid, at least the minimum size and not overlapping an
    earlier one. A panel left out is hidden; an empty list hides them all."""
    if not isinstance(layout, list):
        return [dict(p) for p in DEFAULT_LAYOUT], ["layout is not a list — using the default layout"]
    placed: list[dict] = []
    problems = []
    for item in layout:
        panel = _panel(item)
        if panel is None:
            problems.append(f"layout: ignored {_describe(item)}")
        elif any(p["id"] == panel["id"] for p in placed):
            problems.append(f"layout: {panel['id']} is listed twice — kept the first")
        elif any(_overlap(p, panel) for p in placed):
            problems.append(f"layout: {panel['id']} overlaps another panel — hidden")
        else:
            placed.append(panel)
    return placed, problems


def _panel(item) -> dict | None:
    if not isinstance(item, dict) or item.get("id") not in PANELS:
        return None
    try:
        x, y, w, h = (_int(item.get(k)) for k in ("x", "y", "w", "h"))
    except ValueError:
        return None
    if not (0 <= x and 0 <= y and w >= MIN_WIDTH and h >= MIN_HEIGHT
            and x + w <= GRID_COLUMNS and y + h <= GRID_ROWS):
        return None
    return {"id": item["id"], "x": x, "y": y, "w": w, "h": h}


def _int(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(value)
    return value


def _overlap(a: dict, b: dict) -> bool:
    return a["x"] < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]


def _describe(item) -> str:
    if isinstance(item, dict) and isinstance(item.get("id"), str):
        return f"panel {item['id'][:40]!r} (unknown, or outside the {GRID_COLUMNS}×{GRID_ROWS} grid)"
    return "an entry that isn't a panel"


def clean_hidden_columns(value) -> tuple[dict, list[str]]:
    """Known column ids per table; a table can't hide all of its columns."""
    out = {table: [] for table in TABLE_COLUMNS}
    if not isinstance(value, dict):
        return out, ["hidden_columns is not an object — showing every column"]
    problems = []
    for table, cols in value.items():
        known = TABLE_COLUMNS.get(table)
        if known is None or not isinstance(cols, list):
            problems.append(f"hidden_columns: ignored {str(table)[:40]!r}")
            continue
        hidden = [c for c in known if c in cols]           # in table order, each once
        if len(hidden) == len(known):
            problems.append(f"hidden_columns: {table} can't hide every column — showing them all")
            hidden = []
        out[table] = hidden
    return out, problems


def load(path: str | None) -> tuple[dict, list[str]]:
    """Settings from `path` (defaults when there is no file yet, or no path), and warnings."""
    if not path or not os.path.exists(path):
        return defaults(), []
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as e:
        return defaults(), [f"Ignoring {path}: {e} — using the default layout"]
    settings, problems = clean(data)
    return settings, [f"{path}: {p}" for p in problems]


def save(path: str | None, data, base: dict | None = None) -> tuple[dict, list[str]]:
    """Cleans `data`, writes it to `path` (when given) and returns what was saved. Overrides equal to
    `base` (config.toml's values) are dropped. The file is replaced in one step, so a crash mid-write
    can't leave half a file."""
    settings, problems = clean(data)
    if base is not None:
        settings["overrides"] = prune(settings["overrides"], base)
    if path:
        folder = os.path.dirname(path)
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".desktop-", suffix=".json", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(settings, fh, indent=2)
                fh.write("\n")
            os.replace(tmp, path)
        except BaseException:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise
    return settings, problems


# The window's colour before the page has loaded, per theme (the page's --bg)
BACKGROUNDS = {"dark": "#0b0d10", "dimmed": "#191c22", "light": "#eef0f3"}


def background(settings: dict) -> str:
    return BACKGROUNDS.get(settings.get("appearance", {}).get("theme"), BACKGROUNDS["dark"])
