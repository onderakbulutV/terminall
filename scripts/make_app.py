"""Builds terminALL.app: a double-clickable macOS app that opens the dashboard.

    python3 scripts/make_app.py                      # ~/Applications/terminALL.app, using this clone's launcher
    python3 scripts/make_app.py --command terminall  # for a pipx install (terminall on PATH)
    python3 scripts/make_app.py --desktop            # also put a shortcut on the Desktop
    python3 scripts/make_app.py --terminal           # open the terminal dashboard instead of the window

By default the app opens the dashboard in its own window (terminall --app). With --terminal it opens
a Terminal window instead, fills the screen with it and starts terminALL there. Either way, opening
the app while the dashboard runs brings it to the front instead of starting a second one.

The app is a compiled AppleScript (osacompile), signed ad hoc. macOS asks once whether it may read
the folders your clone and repositories are in (Desktop, Documents…) and control Terminal; a plain
script app would be refused without being asked. The command it runs is kept in a text file inside
the app, never pasted into the script. The icon is drawn by this script, so the repository holds no
binary files. Only the standard library and macOS tools (osacompile, codesign, sips, iconutil) are used."""
from __future__ import annotations

import argparse
import math
import os
import plistlib
import shlex
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TITLE = "terminALL"          # the tab title the terminal dashboard sets while it runs (cli.APP_TITLE)
BUNDLE_ID = "io.github.terminall.launcher"

# What the app does when opened. Contents/Resources holds `command` (what starts terminALL) and
# `mode` ("window" or "terminal").
LAUNCHER = r"""use AppleScript version "2.4"
use framework "AppKit"
use scripting additions

on run
    try
        set res to POSIX path of (path to me) & "Contents/Resources/"
        set launchCommand to do shell script "/bin/cat " & quoted form of (res & "command")
        if (do shell script "/bin/cat " & quoted form of (res & "mode")) is "window" then
            openWindow(launchCommand, res & "@TITLE@.icns")
        else
            openInTerminal(launchCommand)
        end if
    on error errorText number errorNumber
        if errorNumber is -128 then return
        set advice to ""
        if errorNumber is -1743 then set advice to return & return & "Allow terminALL to control Terminal in System Settings › Privacy & Security › Automation, then open it again."
        display alert "terminALL couldn't open its dashboard" message errorText & " (" & errorNumber & ")" & advice as critical
    end try
end run

-- The window: bring a running one to the front, or start `<command> --app` in the background
on openWindow(launchCommand, iconPath)
    -- dashboards started with --app, leaving out demos
    set pids to do shell script "for p in $(/usr/bin/pgrep -f -- " & quoted form of "terminall( .*)? --app" & "); do /bin/ps -o args= -p $p | /usr/bin/grep -q -- --demo || echo $p; done"
    repeat with p in paragraphs of pids
        set dashboardApp to current application's NSRunningApplication's runningApplicationWithProcessIdentifier:((p as text) as integer)
        if dashboardApp is not missing value then
            dashboardApp's activateWithOptions:3
            return
        end if
    end repeat
    -- if it stops with an error (not installed, folder access refused…), say so instead of vanishing
    set failAlert to "/usr/bin/osascript -e " & quoted form of "display alert \"terminALL's window stopped with an error\" message \"Details are in ~/Library/Logs/terminALL.log. If macOS asked for access to a folder and it was refused, allow terminALL in System Settings › Privacy & Security › Files and Folders.\" as critical"
    -- apps opened from Finder don't get the shell's PATH: add the usual install folders
    do shell script "export PATH=\"$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH\" TERMINALL_APP_ICON=" & quoted form of iconPath & "; cd ~; (" & launchCommand & " --app >> \"$HOME/Library/Logs/terminALL.log\" 2>&1 < /dev/null || " & failAlert & ") > /dev/null 2>&1 &"
end openWindow

-- The terminal dashboard: select its tab if it runs, or start it in a Terminal window
on openInTerminal(launchCommand)
    set terminalWasRunning to application "Terminal" is running
    tell application "Terminal"
        if terminalWasRunning then
            repeat with w in windows
                try
                    repeat with ti from 1 to count of tabs of w
                        set t to tab ti of w
                        if custom title of t is "@TITLE@" and busy of t and (processes of t) contains "Python" then
                            set selected of t to true
                            set index of w to 1
                            activate
                            return
                        end if
                    end repeat
                end try
            end repeat
            do script launchCommand
        else
            -- Terminal opens a window of its own when it starts: use it instead of leaving it empty
            activate
            delay 0.5
            if (count of windows) > 0 then
                do script launchCommand in window 1
            else
                do script launchCommand
            end if
        end if
        activate
        delay 0.3
        try
            set zoomed of front window to true
        end try
    end tell
end openInTerminal
"""

# Why the app asks for each permission (shown in the macOS prompt)
USAGE = {
    "NSAppleEventsUsageDescription": "terminALL reads your Terminal tabs' titles and sends the messages you type to them.",
    "NSDesktopFolderUsageDescription": "terminALL reads the projects and git repositories your sessions work in.",
    "NSDocumentsFolderUsageDescription": "terminALL reads the projects and git repositories your sessions work in.",
    "NSDownloadsFolderUsageDescription": "terminALL reads the projects and git repositories your sessions work in.",
    "NSRemovableVolumesUsageDescription": "terminALL reads the projects and git repositories your sessions work in.",
    "NSNetworkVolumesUsageDescription": "terminALL reads the projects and git repositories your sessions work in.",
    # voice input (src/terminall/desktop/voice.py, same text): the window started by the app asks for these
    "NSMicrophoneUsageDescription": "terminALL listens while you dictate a prompt, and only then.",
    "NSSpeechRecognitionUsageDescription": "terminALL turns what you dictate into text on this Mac; nothing is sent to a server.",
}


# ---------------------------------------------------------------------------- the icon
def _png(width: int, height: int, rgba: bytearray) -> bytes:
    rows = b"".join(b"\x00" + bytes(rgba[y * width * 4:(y + 1) * width * 4]) for y in range(height))
    chunk = lambda tag, data: struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def _hex(c: str) -> tuple[int, int, int]:
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


def draw_icon(size: int = 1024) -> bytes:
    """The dashboard's ◆ on a dark, rounded window with the three window buttons. Shapes are drawn
    from signed distances, so edges are smooth without supersampling."""
    s = size / 1024
    bg_top, bg_bottom, border = _hex("#1c2230"), _hex("#0d1117"), _hex("#30363d")
    diamond_a, diamond_b = _hex("#d2a8ff"), _hex("#79c0ff")
    dots = [(_hex("#ff5f57"), 214), (_hex("#febc2e"), 290), (_hex("#28c840"), 366)]
    margin, radius = 100 * s, 185 * s
    cx = cy = size / 2
    out = bytearray(size * size * 4)

    def rounded(px, py):        # signed distance to the rounded square (negative inside)
        qx = abs(px - cx) - (cx - margin - radius)
        qy = abs(py - cy) - (cy - margin - radius)
        return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - radius

    for y in range(size):
        py = y + 0.5
        t = (py - margin) / (size - 2 * margin)
        bg = tuple(round(a + (b - a) * min(max(t, 0), 1)) for a, b in zip(bg_top, bg_bottom))
        for x in range(size):
            px = x + 0.5
            d = rounded(px, py)
            alpha = min(max(0.5 - d, 0), 1)
            if alpha <= 0:
                continue
            color = bg
            if d > -14 * s:                                       # border
                color = _mix(color, border, min(max(d + 14 * s + 0.5, 0), 1))
            for dot, dx in dots:                                  # window buttons
                dd = math.hypot(px - dx * s, py - 214 * s) - 30 * s
                if dd < 1:
                    color = _mix(color, dot, min(max(0.5 - dd, 0), 1))
            # the ◆: |x|+|y| <= r, measured in pixels along the diagonal
            dd = (abs(px - cx) + abs(py - (cy + 40 * s)) - 270 * s) / math.sqrt(2)
            if dd < 1:
                g = min(max((px - (cx - 270 * s)) / (540 * s), 0), 1)
                fill = tuple(round(a + (b - a) * g) for a, b in zip(diamond_a, diamond_b))
                color = _mix(color, fill, min(max(0.5 - dd, 0), 1))
            i = (y * size + x) * 4
            out[i:i + 4] = bytes((*color, round(alpha * 255)))
    return _png(size, size, out)


def _mix(a, b, f):
    return tuple(round(x + (y - x) * f) for x, y in zip(a, b))


def build_icns(dest: str) -> bool:
    """Writes the .icns with sips and iconutil; returns False (the app keeps the default icon) if
    either tool is missing or fails."""
    if not (shutil.which("sips") and shutil.which("iconutil")):
        return False
    with tempfile.TemporaryDirectory() as tmp:
        master = os.path.join(tmp, "icon.png")
        with open(master, "wb") as fh:
            fh.write(draw_icon())
        iconset = os.path.join(tmp, "terminALL.iconset")
        os.mkdir(iconset)
        for px in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                name = f"icon_{px}x{px}{'@2x' if scale == 2 else ''}.png"
                r = subprocess.run(["sips", "-z", str(px * scale), str(px * scale), master, "--out",
                                    os.path.join(iconset, name)], capture_output=True)
                if r.returncode:
                    return False
        return subprocess.run(["iconutil", "-c", "icns", iconset, "-o", dest], capture_output=True).returncode == 0


# ---------------------------------------------------------------------------- the bundle
class BuildError(Exception):
    """A macOS tool failed; the message carries what it printed, so the cause can be seen."""


def run_tool(args: list[str], what: str) -> None:
    r = subprocess.run(args, capture_output=True, text=True)
    if r.returncode:
        detail = (r.stderr or r.stdout or "").strip()
        raise BuildError(f"{what} failed (exit {r.returncode})" + (f": {detail}" if detail else ""))


def build_app(dest_dir: str, command: str, terminal: bool = False) -> str:
    """Compiles the launcher into `<dest_dir>/terminALL.app` (replacing an older one) and returns its path."""
    app = os.path.join(dest_dir, f"{TITLE}.app")
    with tempfile.TemporaryDirectory() as tmp:
        built = os.path.join(tmp, f"{TITLE}.app")
        run_tool(["osacompile", "-o", built, "-e", LAUNCHER.replace("@TITLE@", TITLE)], "osacompile")
        resources = os.path.join(built, "Contents", "Resources")
        for name, text in (("command", command), ("mode", "terminal" if terminal else "window")):
            with open(os.path.join(resources, name), "w") as fh:
                fh.write(text)
        info_path = os.path.join(built, "Contents", "Info.plist")
        with open(info_path, "rb") as fh:
            info = plistlib.load(fh)
        # osacompile asks for every permission an AppleScript might use; keep only ours
        info = {k: v for k, v in info.items() if not (k.startswith("NS") and k.endswith("UsageDescription"))}
        info.update(USAGE, CFBundleName=TITLE, CFBundleDisplayName=TITLE, CFBundleIdentifier=BUNDLE_ID,
                    CFBundleShortVersionString="1.0", CFBundleVersion="1")
        if build_icns(os.path.join(resources, f"{TITLE}.icns")):
            info["CFBundleIconFile"] = TITLE
            info.pop("CFBundleIconName", None)        # the applet's own icon would win over ours
            for leftover in ("applet.icns", "Assets.car"):
                if os.path.exists(os.path.join(resources, leftover)):
                    os.remove(os.path.join(resources, leftover))
        with open(info_path, "wb") as fh:
            plistlib.dump(info, fh)
        # changing the bundle breaks osacompile's signature: sign again (ad hoc, no certificate needed)
        run_tool(["codesign", "--force", "--sign", "-", built], "codesign")
        if os.path.exists(app):
            shutil.rmtree(app)
        shutil.move(built, app)
    subprocess.run(["touch", app])          # make Finder notice the new icon
    return app


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Build terminALL.app, a double-clickable launcher for the dashboard")
    ap.add_argument("--dest", default=os.path.expanduser("~/Applications"), help="folder for the app (default ~/Applications)")
    ap.add_argument("--command", help="command that starts terminALL (default: this clone's ./terminall launcher)")
    ap.add_argument("--desktop", action="store_true", help="also put a shortcut to the app on the Desktop")
    ap.add_argument("--terminal", action="store_true",
                    help="open the dashboard in Terminal instead of its own window")
    a = ap.parse_args(argv)
    if sys.platform != "darwin" or not shutil.which("osacompile"):
        ap.error("terminALL.app is for macOS")
    command = a.command or shlex.quote(os.path.join(REPO, "terminall"))
    os.makedirs(a.dest, exist_ok=True)
    try:
        app = build_app(a.dest, command, terminal=a.terminal)
    except BuildError as e:
        sys.exit(f"make_app: {e}")
    print(f"built {app}\n  runs: {command}{'' if a.terminal else ' --app'}")
    if a.desktop:
        link = os.path.join(os.path.expanduser("~/Desktop"), f"{TITLE}.app")
        if os.path.lexists(link):
            if not os.path.islink(link):
                sys.exit(f"{link} exists and isn't a shortcut — left it alone")
            os.remove(link)
        os.symlink(app, link)
        print(f"  shortcut: {link}")


if __name__ == "__main__":
    main()
