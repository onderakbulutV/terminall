"""The desktop window's settings file: whatever is in it, the window gets a usable layout."""
import json

from terminall.desktop import settings


def test_junk_is_dropped_and_the_rest_kept():
    data = {"layout": [
        {"id": "sessions", "x": 0, "y": 0, "w": 12, "h": 4},
        {"id": "sessions", "x": 0, "y": 4, "w": 6, "h": 4},          # twice
        {"id": "details", "x": 6, "y": 2, "w": 6, "h": 4},           # overlaps sessions
        {"id": "files", "x": 10, "y": 4, "w": 4, "h": 4},            # outside the grid
        {"id": "feed", "x": 0, "y": 4, "w": 1, "h": 4},              # narrower than the minimum
        {"id": "commits", "x": 0, "y": 8, "w": True, "h": 4},        # not a number
        {"id": "<script>", "x": 0, "y": 8, "w": 4, "h": 4},          # unknown panel
        {"id": "commits", "x": 0, "y": 8, "w": 6, "h": 4},
    ], "hidden_columns": {"sessions": ["model", "nope"], "files": "all", "unknown": []}}
    cleaned, problems = settings.clean(data)
    assert [p["id"] for p in cleaned["layout"]] == ["sessions", "commits"]
    assert cleaned["hidden_columns"] == {"sessions": ["model"], "files": [], "commits": []}
    assert len(problems) == 8


def test_a_table_cant_hide_every_column():
    every = [c[0] for c in settings.viewmodel.COMMIT_COLUMNS]
    cleaned, problems = settings.clean({"hidden_columns": {"commits": every}})
    assert cleaned["hidden_columns"]["commits"] == [] and problems


def test_the_default_layout_passes_its_own_checks():
    cleaned, problems = settings.clean(settings.defaults())
    assert cleaned == settings.defaults() and problems == []


def test_a_broken_file_falls_back_to_the_defaults(tmp_path):
    path = tmp_path / "desktop.json"
    path.write_text("{not json")
    loaded, warnings = settings.load(str(path))
    assert loaded == settings.defaults() and warnings
    path.write_text(json.dumps(["a list"]))
    assert settings.load(str(path))[0] == settings.defaults()
    assert settings.load(str(tmp_path / "missing.json")) == (settings.defaults(), [])


def test_saving_replaces_the_file_in_one_step(tmp_path):
    path = tmp_path / "new" / "desktop.json"
    saved, _ = settings.save(str(path), {"layout": []})
    assert json.loads(path.read_text()) == saved and saved["layout"] == []
    assert [f.name for f in path.parent.iterdir()] == ["desktop.json"]      # no temporary file left behind


def test_appearance_keeps_only_allowed_values():
    cleaned, problems = settings.clean({"appearance": {
        "theme": "light", "accent": "#79c0ff", "font_size": 14, "data_font": "Menlo"}})
    assert cleaned["appearance"] == {"theme": "light", "accent": "#79c0ff", "font_size": 14.0, "data_font": "Menlo"}
    assert problems == []
    cleaned, problems = settings.clean({"appearance": {
        "theme": "neon", "accent": "red; background: url(x)", "font_size": 99, "data_font": "x}body{",
        "css": "anything"}})
    assert cleaned["appearance"] == settings.DEFAULT_APPEARANCE and len(problems) == 5
    assert settings.background(cleaned) == "#0b0d10"
    assert settings.background(settings.clean({"appearance": {"theme": "light"}})[0]) == "#eef0f3"


def test_only_the_real_dashboard_saves_window_settings(monkeypatch):
    import importlib.util

    from terminall import cli, config
    from terminall.desktop import window

    monkeypatch.setattr(config, "NOTIFY", config.NOTIFY)      # --no-notify changes it; put it back afterwards
    paths, locks = [], []
    monkeypatch.setattr(window, "run", lambda *a, **kw: paths.append(kw["settings_path"]) or locks.append(kw["locked"]) or False)
    real_find_spec = importlib.util.find_spec
    monkeypatch.setattr(importlib.util, "find_spec", lambda name, *a: object() if name == "webview" else real_find_spec(name, *a))
    cli.main(["--app", "--demo", "--no-notify"])
    cli.main(["--app", "--no-notify"])
    assert paths == [None, settings.SETTINGS_PATH]
    assert locks == [{"notifications.enabled": False}] * 2            # the window can't turn --no-notify back on


def test_overrides_keep_only_values_config_toml_would_accept():
    cleaned, problems = settings.clean({"overrides": {
        "notifications": {"enabled": 1, "sound": "Ping", "finished": False, "bogus": 1},
        "alerts": {"stuck_minutes": 0, "context_warn_percent": 60},
        "colors": {"terminal": "#ffffff"},
    }})
    assert cleaned["overrides"] == {"notifications": {"sound": "Ping", "finished": False},
                                    "alerts": {"context_warn_percent": 60}}
    assert len(problems) == 4
    _, problems = settings.clean({"overrides": {"notifications": {"sound": "a'; rm -rf ~"}}})
    assert problems and "sound" in problems[0]


def test_prune_tells_true_from_one():
    base = {"notifications": {"enabled": True}, "alerts": {"stuck_minutes": 10}}
    assert settings.prune({"notifications": {"enabled": True}, "alerts": {"stuck_minutes": 10.0}}, base) == \
        {"notifications": {}, "alerts": {}}
    assert settings.prune({"notifications": {}, "alerts": {"stuck_minutes": True}}, base) == \
        {"notifications": {}, "alerts": {"stuck_minutes": True}}


def test_every_option_has_a_matching_config_setting():
    base = settings.config_values()
    for section, rows in settings.describe_options(base).items():
        for row in rows:
            assert row["key"] in settings.config.SETTINGS[section]
            assert (row["min"] is None) == (row["kind"] != "number")


def test_voice_settings_default_to_english_and_toggle():
    assert (settings.defaults()["voice_locale"], settings.defaults()["voice_mode"]) == ("en-US", "toggle")


def test_voice_settings_are_saved_and_loaded(tmp_path):
    path = tmp_path / "desktop.json"
    saved, problems = settings.save(str(path), {"voice_locale": "tr-TR", "voice_mode": "push"})
    assert problems == [] and (saved["voice_locale"], saved["voice_mode"]) == ("tr-TR", "push")
    loaded, warnings = settings.load(str(path))
    assert warnings == [] and (loaded["voice_locale"], loaded["voice_mode"]) == ("tr-TR", "push")


def test_other_voice_settings_are_refused(tmp_path):
    for locale, mode in (("de-DE", "hold"), ("tr", "Toggle"), (None, 1), (["en-US"], {"m": "push"})):
        cleaned, problems = settings.clean({"voice_locale": locale, "voice_mode": mode})
        assert (cleaned["voice_locale"], cleaned["voice_mode"]) == ("en-US", "toggle") and len(problems) == 2
    path = tmp_path / "desktop.json"
    path.write_text(json.dumps({"voice_locale": "fr-FR", "voice_mode": "push"}))
    loaded, warnings = settings.load(str(path))
    assert (loaded["voice_locale"], loaded["voice_mode"]) == ("en-US", "push") and len(warnings) == 1
