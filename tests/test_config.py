import pytest

from terminall import config
from terminall.claude import pricing
from terminall.claude.session import Session


@pytest.fixture(autouse=True)
def restore_config():
    """Every test here changes module settings: put them back afterwards."""
    saved = {k: v for k, v in vars(config).items() if k.isupper()}
    prices = dict(pricing.PRICES)
    yield
    vars(config).update(saved)
    pricing.PRICES.clear()
    pricing.PRICES.update(prices)
    pricing.set_price("claude-opus-5-5", prices["claude-opus-5-5"])   # rebuilds the lookup order


def write(tmp_path, text):
    p = tmp_path / "config.toml"
    p.write_text(text)
    return str(p)


def test_missing_default_file_is_silent_but_explicit_one_is_reported(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CONFIG_PATH", str(tmp_path / "nope.toml"))
    assert config.load_file() == []
    assert "not found" in config.load_file(str(tmp_path / "missing.toml"))[0]


def test_applies_settings_colours_and_prices(tmp_path):
    path = write(tmp_path, """
[dashboard]
interval = 2
[notifications]
finished = false
sound = ""
[alerts]
stuck_minutes = 5
[colors]
terminal = "#112233"
sessions = ["#aabbcc"]
[prices]
"claude-test-1" = [1, 2, 0.5]
""")
    assert config.load_file(path) == []
    assert (config.REFRESH_INTERVAL, config.NOTIFY_FINISHED, config.NOTIFY_SOUND, config.STUCK_MINUTES) == (2, False, "", 5)
    assert config.TERMINAL_COLOR == "#112233"
    s = Session(sid="x", name="x", cwd="", live=False, status="", pid=None, tty="-", started=0,
                status_since=0, main=None, agents=[])
    assert s.color == "#aabbcc"
    assert pricing.price_for("claude-test-1-20260101") == (1, 2, 0.5)


def test_bad_values_and_unknown_keys_keep_defaults(tmp_path):
    path = write(tmp_path, """
[dashboard]
interval = "fast"
colour = 1
[colors]
terminal = "cyan"
[nonsense]
x = 1
[prices]
"claude-x" = [1, 2]
""")
    warnings = config.load_file(path)
    assert len(warnings) == 5
    assert config.REFRESH_INTERVAL == 1.0 and config.TERMINAL_COLOR == "#56d4dd"
    assert pricing.price_for("claude-x") is None


def test_broken_toml_is_reported_not_raised(tmp_path):
    assert "Ignoring" in config.load_file(write(tmp_path, "[dashboard\n"))[0]
