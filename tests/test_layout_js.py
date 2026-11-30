"""Runs the layout editor's JavaScript tests (tests/js) with node, when node is installed."""
import os
import shutil
import subprocess

import pytest

TESTS = os.path.join(os.path.dirname(__file__), "js")


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_layout_operations():
    files = sorted(os.path.join(TESTS, f) for f in os.listdir(TESTS) if f.endswith(".test.mjs"))
    result = subprocess.run(["node", "--test", *files], capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stdout + result.stderr
