"""Regenerates docs/screenshot.svg from the demo data (no real sessions appear in it).

    PYTHONPATH=src python scripts/screenshot.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from terminall.demo import build_demo  # noqa: E402
from terminall.tui.app import TerminallApp  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "docs", "screenshot.svg")
SIZE = (160, 46)


async def main():
    store, gateway = build_demo()
    app = TerminallApp(store, gateway)
    async with app.run_test(size=SIZE) as pilot:
        for _ in range(60):                 # wait until the first refresh has filled the table
            await pilot.pause(0.1)
            if len(app.query_one("#sessions").keys) >= 5:
                break
        await pilot.pause(1.0)
        app.save_screenshot(os.path.basename(OUT), path=os.path.dirname(OUT))
    print("wrote", os.path.normpath(OUT))


asyncio.run(main())
