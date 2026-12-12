"""The ./terminall launcher: it installs the requirements on the first run and again whenever
requirements.txt changed, so an update that needs a new package works after a pull and a restart."""
import os
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.join(os.path.dirname(__file__), "..")

pytestmark = pytest.mark.skipif(not shutil.which("zsh") or sys.platform != "darwin", reason="the launcher is a zsh script for macOS")

FAKE_PYTHON = """#!/bin/sh
# records what the launcher asked of the virtualenv's python, and stands in for pip and terminALL
echo "$@ | PYTHONPATH=$PYTHONPATH | LAUNCHER=$TERMINALL_LAUNCHER" >> "$(dirname "$0")/../calls"
case "$*" in *"pip install"*) [ -e "$(dirname "$0")/../offline" ] && exit 1 ;; esac
exit 0
"""


@pytest.fixture
def clone(tmp_path):
    shutil.copy(os.path.join(ROOT, "terminall"), tmp_path / "terminall")
    (tmp_path / "requirements.txt").write_text("textual>=8.2,<9\n")
    bin_ = tmp_path / ".venv" / "bin"
    bin_.mkdir(parents=True)
    (bin_ / "python").write_text(FAKE_PYTHON)
    (bin_ / "python").chmod(0o755)
    return tmp_path


def launch(clone, *args):
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "TERMINALL_LAUNCHER")}
    r = subprocess.run([str(clone / "terminall"), *args], env=env, capture_output=True, text=True, timeout=20)
    calls = (clone / ".venv" / "calls").read_text().splitlines()
    (clone / ".venv" / "calls").unlink()
    return r, calls


def test_requirements_are_installed_once_and_again_when_they_change(clone):
    r, calls = launch(clone, "--app")
    assert r.returncode == 0
    assert calls[0].startswith("-m pip install -q -r") and calls[1].startswith("-m terminall --app")
    r, calls = launch(clone, "--app")                                       # unchanged: straight to terminALL
    assert [c.split(" |")[0] for c in calls] == ["-m terminall --app"]
    (clone / "requirements.txt").write_text("textual>=8.2,<9\npyobjc-framework-Speech>=10\n")   # an update
    r, calls = launch(clone)
    assert calls[0].startswith("-m pip install") and len(calls) == 2


def test_terminall_runs_from_the_clone_and_knows_its_launcher(clone):
    r, calls = launch(clone)
    run = calls[-1]
    assert f"PYTHONPATH={clone.resolve()}/src" in run and f"LAUNCHER={clone.resolve()}/terminall" in run


def test_an_update_that_cant_be_installed_still_starts_and_tries_again(clone):
    launch(clone)
    (clone / "requirements.txt").write_text("something-new\n")
    (clone / ".venv" / "offline").write_text("")
    r, calls = launch(clone)
    assert r.returncode == 0 and "couldn't install the updated requirements" in r.stderr
    assert calls[-1].startswith("-m terminall")
    (clone / ".venv" / "offline").unlink()
    r, calls = launch(clone)                                                # online again: installed now
    assert calls[0].startswith("-m pip install")
