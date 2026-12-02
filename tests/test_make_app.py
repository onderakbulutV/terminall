"""scripts/make_app.py: the launcher app compiles, keeps the command out of the script and asks only
for the permissions it needs. Builds into a temporary folder; nothing is opened."""
import importlib.util
import os
import plistlib
import shutil
import sys

import pytest

SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts", "make_app.py")
spec = importlib.util.spec_from_file_location("make_app", SCRIPT)
make_app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_app)


@pytest.fixture(autouse=True)
def separate_bundle_id(monkeypatch):
    # a separate id, so the throwaway apps are never mistaken for an installed terminALL.app
    monkeypatch.setattr(make_app, "BUNDLE_ID", "io.github.terminall.tests")


needs_macos = pytest.mark.skipif(sys.platform != "darwin" or not shutil.which("osacompile")
                                 or not shutil.which("codesign"), reason="builds a macOS app")


@needs_macos
@pytest.mark.parametrize("terminal", [False, True])
def test_builds_the_app(tmp_path, terminal):
    command = "'/path with spaces/terminall'; echo \"$HOME\""
    app = make_app.build_app(str(tmp_path), command, terminal=terminal)
    res = os.path.join(app, "Contents", "Resources")
    with open(os.path.join(res, "command")) as fh:
        assert fh.read() == command
    with open(os.path.join(res, "mode")) as fh:
        assert fh.read() == ("terminal" if terminal else "window")
    with open(os.path.join(app, "Contents", "Info.plist"), "rb") as fh:
        info = plistlib.load(fh)
    assert info["CFBundleIdentifier"] == make_app.BUNDLE_ID
    assert info["CFBundleName"] == "terminALL"
    asked = {k for k in info if k.endswith("UsageDescription")}
    assert asked == set(make_app.USAGE)              # not camera, contacts… as osacompile adds by default
    # the command lives in its own file, not in the compiled script
    for root, _, files in os.walk(app):
        for name in files:
            if name not in ("command",):
                with open(os.path.join(root, name), "rb") as fh:
                    assert b"path with spaces" not in fh.read()


@needs_macos
def test_rebuilding_replaces_the_old_app(tmp_path):
    first = make_app.build_app(str(tmp_path), "one")
    open(os.path.join(first, "Contents", "Resources", "stale"), "w").close()
    second = make_app.build_app(str(tmp_path), "two")
    assert first == second
    assert not os.path.exists(os.path.join(second, "Contents", "Resources", "stale"))


def test_a_failing_tool_says_what_it_printed(tmp_path, monkeypatch, capsys):
    """A build that fails (no osacompile access in a sandbox, say) shows the tool's own message."""
    class Done:
        returncode, stdout, stderr = 1, "", "osacompile: couldn't save changes to the script\n"
    monkeypatch.setattr(make_app.subprocess, "run", lambda *a, **k: Done())
    monkeypatch.setattr(make_app.sys, "platform", "darwin")
    monkeypatch.setattr(make_app.shutil, "which", lambda name: "/usr/bin/" + name)
    with pytest.raises(SystemExit) as e:
        make_app.main(["--dest", str(tmp_path), "--command", "terminall"])
    assert str(e.value) == "make_app: osacompile failed (exit 1): osacompile: couldn't save changes to the script"
    assert not (tmp_path / "terminALL.app").exists()
