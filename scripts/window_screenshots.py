"""Regenerates the README's pictures of the window from the demo data (no real sessions appear in them).

    PYTHONPATH=src python scripts/window_screenshots.py

Opens the window on --demo data, drives it like a user would and saves docs/window.png (the dashboard)
and docs/agent-background.png (a task card running in the background, asking to run a command). The
demo's background runs are scripted: nothing is started and no terminal is touched. macOS only: it
needs Screen Recording permission for the terminal it runs in (screencapture)."""
import os
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import Quartz  # noqa: E402  (installed with pywebview on macOS)
import webview  # noqa: E402

from terminall import demo  # noqa: E402
from terminall.agent.runs import fake  # noqa: E402
from terminall.desktop.bridge import Bridge  # noqa: E402
from terminall.desktop.window import WINDOW_SIZE, page_path  # noqa: E402

DOCS = os.path.join(os.path.dirname(__file__), "..", "docs")
WIDTH = 1600                  # pixels the saved pictures are scaled down to
REQUEST = "In docs-site fix the broken link in the getting-started guide."


def capture(name: str) -> None:
    windows = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID)
    area = lambda w: w.get("kCGWindowBounds", {}).get("Width", 0) * w.get("kCGWindowBounds", {}).get("Height", 0)
    ours = [w for w in windows if w.get("kCGWindowOwnerPID") == os.getpid() and w.get("kCGWindowLayer") == 0]
    wid = max(ours, key=area)["kCGWindowNumber"]                       # the window, not a helper of it
    path = os.path.normpath(os.path.join(DOCS, name))
    subprocess.run(["screencapture", "-x", "-o", "-l", str(wid), path], check=True)
    subprocess.run(["sips", "-Z", str(WIDTH), path], check=True, capture_output=True)
    print("wrote", path)


def until(window, script: str, timeout: float = 20) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        if window.evaluate_js(script):
            return True
        time.sleep(0.3)
    return False


def press(window, key: str) -> None:
    window.evaluate_js(f"document.dispatchEvent(new KeyboardEvent('keydown', {{key: '{key}', bubbles: true}}))")


def quiet(window) -> None:
    """Clears the notices in the corner (they would cover part of the picture)."""
    window.evaluate_js("document.getElementById('toasts').replaceChildren()")


def run(window, bridge, stop) -> None:
    try:
        if not until(window, "document.querySelectorAll('tr[data-key]').length >= 5", 30):
            raise RuntimeError("the sessions table didn't fill in")
        time.sleep(2.5)                                     # every panel filled in
        quiet(window)
        capture("window.png")

        for _ in range(6):                                  # the chat opens once the page takes keys
            press(window, "g")
            if until(window, "!!document.querySelector('.agent-request')", 2):
                break
        window.evaluate_js(f"const a = document.querySelector('.agent-request'); a.value = {REQUEST!r};"
                           "a.dispatchEvent(new Event('input'))")
        window.evaluate_js("[...document.querySelectorAll('.btn')].find(b => b.textContent === 'Draft tasks').click()")
        until(window, "!!document.querySelector('.agent-session select')")
        window.evaluate_js("const s = document.querySelector('.agent-session select'); s.value = 'background:claude';"
                           "s.dispatchEvent(new Event('change'))")
        until(window, "[...document.querySelectorAll('.btn')].some(b => b.textContent === 'Approve and run in the background')")
        window.evaluate_js("[...document.querySelectorAll('.btn')]"
                           ".find(b => b.textContent === 'Approve and run in the background').click()")
        until(window, "!!document.querySelector('.agent-ask')", 30)
        time.sleep(1.0)
        quiet(window)
        # to the very end of the chat, so the docked composer below it doesn't cover the card's Stop button
        window.evaluate_js("const s = document.querySelector('.agent-scroll'); s.scrollTop = s.scrollHeight")
        time.sleep(0.8)
        capture("agent-background.png")
    except Exception as e:                                  # say what went wrong, and still close
        print("failed:", e, file=sys.stderr)
    finally:
        stop.set()
        window.destroy()


def main() -> None:
    fake.DEMO_PACE = 0.8
    store, gateway = demo.build_demo()
    bridge = Bridge(store, gateway, agent_demo=True)
    stop = threading.Event()

    def refresh():
        while not stop.is_set():
            store.refresh()
            bridge.agent_tick()
            stop.wait(1)

    threading.Thread(target=refresh, daemon=True).start()
    window = webview.create_window("terminALL", url=page_path(), js_api=bridge, width=WINDOW_SIZE[0],
                                   height=WINDOW_SIZE[1], background_color=bridge._background())
    try:
        webview.start(run, (window, bridge, stop), http_server=True, private_mode=True)
    finally:
        demo.remove_demo_files()


if __name__ == "__main__":
    main()
