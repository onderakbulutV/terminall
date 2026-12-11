"""Regenerates the README's pictures of the window from the demo data (no real sessions appear in them).

    PYTHONPATH=src python scripts/window_screenshots.py
    PYTHONPATH=src python scripts/window_screenshots.py --recording

Opens the window on --demo data, drives it like a user would and saves docs/window.png (the dashboard),
docs/agent-background.png (a task card running in the background, asking to run a command) and
docs/agents.png (a product manager agent whose plan is agreed, its first developer step waiting for you).
--recording instead saves docs/demo.gif, a captioned clip of about half a minute: the sessions, Needs
attention, then one request drafted into task cards for two projects, each with its destination. The
demo's background runs are scripted: nothing is started and no terminal is touched. macOS only: it
needs Screen Recording permission for the terminal it runs in (screencapture). Only terminALL's own
window is captured, also when it opens on another Space."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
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
FEATURE = "In mobile-app, retry a request that got a 429 once, after its Retry-After time."

RECORDING = "demo.gif"
RECORDING_SIZE = (1120, 700)  # window size for the clip: smaller than usual, so the text is larger in it
RECORDING_FONT = 15           # px, instead of the default 12.5, so names stay readable on a phone
RECORDING_WIDTH = 1120        # pixels the clip's frames are scaled down to
FRAME_EVERY = 0.25            # seconds between frames
CHAT_CAPTION = 120            # px from the bottom: General Agent Chat's request field is below it
TWO_PROJECTS = "In mobile-app add a retry when the order list fails to load, and in docs-site document how the retry works."
CAPTION = """(() => {
  let c = document.getElementById('demo-caption');
  if (!c) {
    c = document.createElement('div');
    c.id = 'demo-caption';
    c.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:99999;'
      + 'max-width:92%;padding:12px 22px;border-radius:12px;background:rgba(10,12,16,.9);color:#fff;'
      + 'font:600 23px/1.3 -apple-system,system-ui,sans-serif;text-align:center;'
      + 'box-shadow:0 6px 24px rgba(0,0,0,.45);pointer-events:none';
    document.body.append(c);
  }
  c.textContent = TEXT;
  c.style.bottom = BOTTOM + 'px';
  document.getElementById('toasts').style.display = 'none';   // no notices over the clip
})()"""


def window_id() -> int:
    """terminALL's window, on screen or not: a window on another Space can still be captured by its id."""
    windows = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionAll, Quartz.kCGNullWindowID)
    area = lambda w: w.get("kCGWindowBounds", {}).get("Width", 0) * w.get("kCGWindowBounds", {}).get("Height", 0)
    ours = [w for w in windows if w.get("kCGWindowOwnerPID") == os.getpid() and w.get("kCGWindowLayer") == 0]
    return max(ours, key=area)["kCGWindowNumber"]                      # the window, not a helper of it


def capture(name: str) -> None:
    path = os.path.normpath(os.path.join(DOCS, name))
    subprocess.run(["screencapture", "-x", "-o", "-l", str(window_id()), path], check=True)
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
        agents(window)
    except Exception as e:                                  # say what went wrong, and still close
        print("failed:", e, file=sys.stderr)
    finally:
        stop.set()
        window.destroy()


def agents(window) -> None:
    """The Agents tab: a product manager started on FEATURE, its plan written and revised by the planner, and
    the first developer step waiting for approval."""
    window.evaluate_js("document.querySelector('.agent-view-tab[data-view=\"agents\"]').click()")
    if not until(window, "!!document.querySelector('.agents-new .agents-text')", 5):
        raise RuntimeError("the Agents tab didn't open")
    window.evaluate_js(f"const t = document.querySelector('.agents-new .agents-text'); t.value = {json.dumps(FEATURE)};"
                       "t.dispatchEvent(new Event('input'))")
    time.sleep(0.5)
    window.evaluate_js("document.querySelector('.agents-new .agents-start-button').click()")
    step = ("(() => { const c = document.querySelector('.agents-item .agents-step .agent-card');"
            " return c && [...c.querySelectorAll('button')].some(b => b.textContent.startsWith('Approve')) && c; })()")
    end = time.time() + 120
    while time.time() < end:                            # approve the planner's steps, allow what they ask
        if window.evaluate_js(f"(() => {{ const c = {step}; return !!c && c.textContent.includes('Developer'); }})()"):
            break
        window.evaluate_js(f"(() => {{ const c = {step}; if (c) [...c.querySelectorAll('button')]"
                           ".find(b => b.textContent.startsWith('Approve')).click(); })()")
        window.evaluate_js("(() => { const b = [...document.querySelectorAll('.agents-item button')]"
                           ".find(b => b.textContent === 'Allow' && !b.disabled); if (b) b.click(); })()")
        time.sleep(0.6)
    else:
        raise RuntimeError("the developer step didn't come")
    time.sleep(1.0)
    quiet(window)
    window.evaluate_js("const s = document.querySelector('.agents-view');"
                       "s.scrollTop += document.querySelector('.agents-item').getBoundingClientRect().top"
                       " - s.getBoundingClientRect().top - 20")         # the agent at the top, under the tabs
    time.sleep(0.8)
    capture("agents.png")


def caption(window, text: str, bottom: int = 28) -> None:
    """A caption over the window, `bottom` pixels from its lower edge (above General Agent Chat's field)."""
    window.evaluate_js(CAPTION.replace("TEXT", json.dumps(text)).replace("BOTTOM", str(bottom)))


class Frames(threading.Thread):
    """Captures the window every FRAME_EVERY seconds into a folder until stopped."""

    def __init__(self, folder: str) -> None:
        super().__init__(daemon=True)
        self.folder, self.taken, self.missed, self.done = folder, [], 0, threading.Event()

    def run(self) -> None:
        wid = window_id()
        while not self.done.is_set():
            start = time.time()
            path = os.path.join(self.folder, f"{len(self.taken):04d}.png")
            if subprocess.run(["screencapture", "-x", "-o", "-l", str(wid), path], capture_output=True).returncode:
                self.missed += 1                            # the frame before it is shown longer
            else:
                self.taken.append((start, path))
            self.done.wait(max(0.0, FRAME_EVERY - (time.time() - start)))

    def stop(self) -> list[tuple[str, float]]:
        """Ends the capture; returns each frame with how long it is shown."""
        self.done.set()
        self.join()
        if not self.taken or self.missed > len(self.taken) // 10:
            raise RuntimeError(f"{self.missed} of {self.missed + len(self.taken)} frames couldn't be captured")
        ends = [t for t, _ in self.taken[1:]] + [self.taken[-1][0] + 2.0]   # hold the last frame
        return [(path, end - t) for (t, path), end in zip(self.taken, ends)]


def write_gif(frames: list[tuple[str, float]], path: str) -> None:
    """Scales the frames to RECORDING_WIDTH and writes them as a looping GIF (macOS ImageIO, no extra tools).
    A frame identical to the one before it only lengthens that one."""
    merged: list[list] = []
    for frame, seconds in frames:
        subprocess.run(["sips", "-Z", str(RECORDING_WIDTH), frame], check=True, capture_output=True)
        with open(frame, "rb") as f:
            data = f.read()
        if merged and merged[-1][2] == data:
            merged[-1][1] += seconds
        else:
            merged.append([frame, seconds, data])
    url = Quartz.CFURLCreateFromFileSystemRepresentation(None, path.encode(), len(path.encode()), False)
    gif = Quartz.CGImageDestinationCreateWithURL(url, "com.compuserve.gif", len(merged), None)
    Quartz.CGImageDestinationSetProperties(
        gif, {Quartz.kCGImagePropertyGIFDictionary: {Quartz.kCGImagePropertyGIFLoopCount: 0}})
    for frame, seconds, _ in merged:
        source = Quartz.CGImageSourceCreateWithURL(
            Quartz.CFURLCreateFromFileSystemRepresentation(None, frame.encode(), len(frame.encode()), False), None)
        delay = round(seconds, 2)
        Quartz.CGImageDestinationAddImage(gif, Quartz.CGImageSourceCreateImageAtIndex(source, 0, None), {
            Quartz.kCGImagePropertyGIFDictionary: {Quartz.kCGImagePropertyGIFDelayTime: delay,
                                                   Quartz.kCGImagePropertyGIFUnclampedDelayTime: delay}})
    if not Quartz.CGImageDestinationFinalize(gif):
        raise RuntimeError("couldn't write " + path)
    print("wrote", path, f"({len(merged)} frames, {os.path.getsize(path) // 1024} KB)")


def record(window, bridge, stop) -> None:
    """The captioned clip: the sessions, Needs attention, then one request drafted into two task cards."""
    folder = tempfile.mkdtemp(prefix="terminall-recording-")
    try:
        if not until(window, "document.querySelectorAll('tr[data-key]').length >= 5", 30):
            raise RuntimeError("the sessions table didn't fill in")
        window.resize(*RECORDING_SIZE)
        window.evaluate_js(f"document.documentElement.style.setProperty('--font-size', '{RECORDING_FONT}px')")
        time.sleep(2.5)                                     # every panel filled in, at the new size
        caption(window, "Every Claude Code, Codex and terminal session, by project")
        frames = Frames(folder)
        frames.start()
        time.sleep(5)

        window.evaluate_js("document.getElementById('attention').click()")
        caption(window, "Needs attention: only the sessions waiting for you")
        time.sleep(5)
        window.evaluate_js("document.getElementById('attention').click()")

        for _ in range(6):                                  # the chat opens once the page takes keys
            press(window, "g")
            if until(window, "!!document.querySelector('.agent-request')", 2):
                break
        caption(window, "One request for two projects", CHAT_CAPTION)
        for end in range(4, len(TWO_PROJECTS) + 4, 4):      # typed in, a few letters at a time
            window.evaluate_js(f"const a = document.querySelector('.agent-request'); "
                               f"a.value = {json.dumps(TWO_PROJECTS[:end])}; a.dispatchEvent(new Event('input'))")
            time.sleep(0.12)
        time.sleep(1.2)
        window.evaluate_js("[...document.querySelectorAll('.btn')].find(b => b.textContent === 'Draft tasks').click()")
        if not until(window, "document.querySelectorAll('.agent-card').length >= 2", 15):
            raise RuntimeError("the two task cards didn't appear")
        caption(window, "A task card per project, each with its session", CHAT_CAPTION)
        time.sleep(4.5)
        window.evaluate_js("document.querySelectorAll('.agent-card')[1].scrollIntoView({behavior: 'smooth'})")
        time.sleep(4)
        window.evaluate_js("const s = document.querySelector('.agent-scroll');"
                           "s.scrollTo({top: s.scrollHeight, behavior: 'smooth'})")
        caption(window, "The exact prompt waits for your approval", CHAT_CAPTION)
        time.sleep(5)
        write_gif(frames.stop(), os.path.normpath(os.path.join(DOCS, RECORDING)))
    except Exception as e:                                  # say what went wrong, and still close
        print("failed:", e, file=sys.stderr)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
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
        webview.start(record if "--recording" in sys.argv[1:] else run, (window, bridge, stop),
                      http_server=True, private_mode=True)
    finally:
        demo.remove_demo_files()


if __name__ == "__main__":
    main()
