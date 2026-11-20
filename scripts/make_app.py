"""Builds terminALL.app: a double-clickable macOS app that opens the dashboard in Terminal.

    python3 scripts/make_app.py                      # ~/Applications/terminALL.app, using this clone's launcher
    python3 scripts/make_app.py --command terminall  # for a pipx install (terminall on PATH)
    python3 scripts/make_app.py --desktop            # also put a shortcut on the Desktop

Clicking the app brings an open dashboard to the front instead of starting a second one; otherwise it
opens a Terminal window, fills the screen with it and starts terminALL there. The icon is drawn by
this script, so the repository holds no binary files. Only the standard library and macOS tools
(sips, iconutil) are used."""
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
TITLE = "terminALL"          # the window title the dashboard sets while it runs (cli.APP_TITLE)

# The app's executable: finds a running dashboard by its title, or starts one. The command to run is
# passed as an argument, never pasted into the script text.
LAUNCHER = """#!/bin/zsh
# terminALL.app — opens the terminALL dashboard in Terminal, or brings it to the front if it's open.
LOG="$HOME/Library/Logs/terminALL.log"
exec /usr/bin/osascript - {command} 2>>"$LOG" <<'APPLESCRIPT'
on run argv
    try
        openDashboard(item 1 of argv)
    on error errorText number errorNumber
        set advice to ""
        if errorNumber is -1743 then set advice to return & return & "Allow terminALL to control Terminal in System Settings › Privacy & Security › Automation, then open it again."
        display alert "terminALL couldn't open its dashboard" message errorText & " (" & errorNumber & ")" & advice as critical
        error errorText number errorNumber
    end try
end run

on openDashboard(launchCommand)
    set terminalWasRunning to application "Terminal" is running
    tell application "Terminal"
        if terminalWasRunning then
            repeat with w in windows
                try
                    repeat with ti from 1 to count of tabs of w
                        set t to tab ti of w
                        if custom title of t is "{title}" and busy of t and (processes of t) contains "Python" then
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
end openDashboard
APPLESCRIPT
"""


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
def build_app(dest_dir: str, command: str) -> str:
    app = os.path.join(dest_dir, f"{TITLE}.app")
    if os.path.exists(app):
        shutil.rmtree(app)
    macos, resources = os.path.join(app, "Contents", "MacOS"), os.path.join(app, "Contents", "Resources")
    os.makedirs(macos)
    os.makedirs(resources)
    exe = os.path.join(macos, TITLE)
    with open(exe, "w") as fh:
        fh.write(LAUNCHER.format(command=shlex.quote(command), title=TITLE))
    os.chmod(exe, 0o755)
    has_icon = build_icns(os.path.join(resources, f"{TITLE}.icns"))
    info = {
        "CFBundleName": TITLE, "CFBundleDisplayName": TITLE, "CFBundleExecutable": TITLE,
        "CFBundleIdentifier": "io.github.terminall.launcher", "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": "1.0", "CFBundleVersion": "1", "LSMinimumSystemVersion": "11.0",
        "NSAppleEventsUsageDescription": "terminALL opens its dashboard in a Terminal window.",
    }
    if has_icon:
        info["CFBundleIconFile"] = TITLE
    with open(os.path.join(app, "Contents", "Info.plist"), "wb") as fh:
        plistlib.dump(info, fh)
    subprocess.run(["touch", app])          # make Finder notice the new icon
    return app


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Build terminALL.app, a double-clickable launcher for the dashboard")
    ap.add_argument("--dest", default=os.path.expanduser("~/Applications"), help="folder for the app (default ~/Applications)")
    ap.add_argument("--command", help="command that starts terminALL (default: this clone's ./terminall launcher)")
    ap.add_argument("--desktop", action="store_true", help="also put a shortcut to the app on the Desktop")
    a = ap.parse_args(argv)
    if sys.platform != "darwin":
        ap.error("terminALL.app is for macOS")
    command = a.command or shlex.quote(os.path.join(REPO, "terminall"))
    os.makedirs(a.dest, exist_ok=True)
    app = build_app(a.dest, command)
    print(f"built {app}\n  runs: {command}")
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
