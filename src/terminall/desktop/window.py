"""The desktop app's native window: a WebKit view on the page in `web/`, with the bridge behind it.

Data is refreshed on a background thread, as in the terminal interface; the page asks the bridge
for the current state about once a second and draws it."""
from __future__ import annotations

import os
import sys
import threading
import time
from collections.abc import Callable
from importlib import resources

from ..notifications import Notifier
from ..store import Store
from ..system.terminal_app import TerminalGateway
from .bridge import Bridge
from .tags import FILE_NAME as TAGS_FILE
from .voice import AppleBackend, DemoBackend, Voice

WINDOW_SIZE = (1440, 900)
MIN_SIZE = (900, 560)


def name_app(title: str = "terminALL") -> None:
    """Shows `title` instead of "Python" in the menu bar and the app menu. pywebview reads the name
    from the main bundle's info dictionary, so this must run before the window is created."""
    try:
        import AppKit
    except ImportError:
        return
    bundle = AppKit.NSBundle.mainBundle()
    for info in (bundle.localizedInfoDictionary(), bundle.infoDictionary()):
        if info is not None:
            info["CFBundleName"] = title


def app_icon() -> str | None:
    """The icon terminALL.app passes in TERMINALL_APP_ICON (scripts/make_app.py), shown in the Dock."""
    path = os.environ.get("TERMINALL_APP_ICON", "")
    return path if path.endswith(".icns") and os.path.isfile(path) else None


RESTART_GRACE = 4.0       # seconds the old window gets to close after /restart before the process is ended


def _exit_after(seconds: float, demo: bool) -> None:
    time.sleep(seconds)
    if demo:
        from ..demo import remove_demo_files
        remove_demo_files()
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.flush()
        except Exception:
            pass
    os._exit(0)


def page_path() -> str:
    """The page's entry file, wherever the package is installed."""
    return str(resources.files("terminall.desktop") / "web" / "index.html")


def run(store: Store, gateway: TerminalGateway, interval: float = 1.0, warnings: list[str] | None = None,
        settings_path: str | None = None, config_base: dict | None = None,
        locked: dict | None = None, demo: bool = False, relaunch: Callable[[], None] | None = None) -> bool:
    """Opens the window and blocks until it is closed. Returns True when /restart asked for a fresh start.
    settings_path: where the layout is saved; None keeps changes only until the window closes.
    relaunch: starts the fresh copy on /restart. This process then closes its window and ends: it isn't
    replaced in place (os.execv), which can leave the old window on screen, frozen."""
    import webview          # imported here so the rest of terminALL works without pywebview installed

    restart = threading.Event()
    stop = threading.Event()
    window = None

    def on_restart():
        if restart.is_set():
            return
        restart.set()
        bridge._shutdown()                  # os._exit below skips every cleanup: background runs end here
        if relaunch is not None:
            relaunch()
        # this process must end even if the window doesn't close cleanly: a window that stayed would be
        # a frozen copy next to the new one
        threading.Thread(target=_exit_after, args=(RESTART_GRACE, demo), daemon=True).start()
        if window is not None:
            window.destroy()

    from ..agent.keychain import Keychain
    folder = os.path.dirname(settings_path) if settings_path else None      # None: the demo keeps nothing
    # voice input: the demo hears a made-up sentence and never opens the microphone
    voice = Voice(DemoBackend() if demo else AppleBackend())
    bridge = Bridge(store, gateway, on_restart=on_restart, settings_path=settings_path,
                    config_base=config_base, locked=locked, keychain=None if demo else Keychain(), agent_demo=demo,
                    library_path=os.path.join(folder, "library.json") if folder else None,
                    presets_path=os.path.join(folder, "presets.json") if folder else None,
                    inbox_path=os.path.join(folder, "agent-inbox.json") if folder else None,
                    tags_path=os.path.join(folder, TAGS_FILE) if folder else None,
                    agent_types_path=os.path.join(folder, "agent-types.json") if folder else None, voice=voice)
    for w in warnings or []:
        bridge._notice_text(w, title="Config file", severity="warning", timeout=12)

    notifier = Notifier(gateway)

    def refresh_loop():
        while not stop.is_set():
            started = time.time()
            try:
                store.refresh()
                bridge._tags_tick()             # a Codex window's tags move to its thread; exited shells' go
                bridge.agent_tick()             # a chain's step may have answered: prepare the next one
                runs = bridge._run_sessions()
                with store.lock:
                    notices = notifier.check([s for s in store.sessions if s.sid not in runs], time.time())
                if notices:
                    threading.Thread(target=notifier.send, args=(notices,), daemon=True).start()
            except Exception as e:          # keep refreshing: one bad read must not freeze the window
                bridge._notice_text(f"Refresh failed: {e}", severity="error", timeout=6)
            stop.wait(max(0.05, interval - (time.time() - started)))

    name_app()
    window = webview.create_window("terminALL", url=page_path(), js_api=bridge, width=WINDOW_SIZE[0],
                                   height=WINDOW_SIZE[1], min_size=MIN_SIZE, background_color=bridge._background(),
                                   text_select=True)
    threading.Thread(target=refresh_loop, daemon=True).start()
    try:
        webview.start(http_server=True, private_mode=True, icon=app_icon())
    finally:
        stop.set()
        voice.close()                       # the microphone is released with the window, whatever happened
        bridge._shutdown()
    return restart.is_set()
