// Opening a preset is two steps. planPreset says, item by item, what would happen: reuse a matching open
// session or terminal, open a new one, or skip (the folder is gone). launchPreset then opens only what the
// plan said to open, one at a time, and reports each item on its own, so one failure doesn't hide others.
import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { cut } from "../config/cleaning";
import type { Panel } from "../config/windowLayout";
import { cleanCommand } from "./text";
import { KIND_LABEL, MAX_ITEMS, type Preset, type PresetItem, type PresetKind } from "./preset";

/** An open Claude Code or Codex session, as the dashboard knows it. */
export interface OpenSession {
  key: string;
  agent: "claude" | "codex";
  cwd: string;
  name: string;
  live: boolean;
}

/** An open plain terminal. */
export interface OpenTerminal {
  key: string;
  cwd: string;
  label: string;
}

export interface OpenNow {
  sessions: OpenSession[];
  terminals: OpenTerminal[];
}

export interface PlanRow {
  index: number;
  folder: string;
  kind: PresetKind;
  kindLabel: string;
  title: string;
  action: "reuse" | "open" | "skip";
  why: string;
  /** reuse: the key of the open session or terminal. */
  key?: string;
}

export interface LaunchRow extends PlanRow {
  result: "opened" | "failed" | "reused" | "skipped";
  /** opened: the new terminal's id. */
  terminal?: string;
}

/** Opens a terminal in `folder` (starting Claude Code or Codex there unless kind is "terminal"). */
export type OpenTerminalFn = (folder: string, kind: PresetKind, title: string) => { ok: boolean; result: string };

export interface PlanFs {
  isDir: (path: string) => boolean;
  realpath: (path: string) => string;
}

const diskFs: PlanFs = {
  isDir: (path) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  },
  realpath: (path) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  },
};

/** What opening the preset would do, item by item. */
export function planPreset(preset: Preset, open: OpenNow, fs: PlanFs = diskFs): PlanRow[] {
  const used = new Set<string>();
  return preset.items.map((item, index): PlanRow => {
    const row = { index, folder: item.folder, kind: item.kind, kindLabel: KIND_LABEL[item.kind], title: item.title };
    if (!fs.isDir(item.folder)) return { ...row, action: "skip", why: "The folder doesn't exist." };
    const match = liveMatch(item, open, used, fs);
    if (match) {
      used.add(match.key);
      return { ...row, action: "reuse", key: match.key, why: `${match.name} is already open there.` };
    }
    const start = item.kind === "terminal" ? "" : ` and starts ${item.kind}`;
    return { ...row, action: "open", why: `Opens a new terminal${start} there.` };
  });
}

/** An open session (or, for a terminal, a plain terminal) of the same kind in the same folder. */
function liveMatch(item: PresetItem, open: OpenNow, used: Set<string>, fs: PlanFs): { key: string; name: string } | null {
  const same = (a: string, b: string) => Boolean(a && b) && fs.realpath(a) === fs.realpath(b);
  if (item.kind === "terminal") {
    const t = open.terminals.find((t) => !used.has(t.key) && same(t.cwd, item.folder));
    return t ? { key: t.key, name: `⌨ ${t.label}` } : null;
  }
  const s = open.sessions.find((s) => s.live && s.agent === item.kind && !used.has(s.key) && same(s.cwd, item.folder));
  return s ? { key: s.key, name: s.name } : null;
}

/** Opens what the plan said to open. Returns a result per item (the plan's rows, updated). */
export function launchPreset(rows: PlanRow[], preset: Preset, openTerminal: OpenTerminalFn): LaunchRow[] {
  return rows.map((row): LaunchRow => {
    if (row.action === "reuse") return { ...row, result: "reused" };
    if (row.action === "skip") return { ...row, result: "skipped" };
    const item = preset.items[row.index];
    const { ok, result } = openTerminal(item.folder, item.kind, item.title);
    return ok
      ? { ...row, result: "opened", terminal: result, why: `Opened ${result}.` }
      : { ...row, result: "failed", why: `Couldn't open it: ${result}` };
  });
}

/** A preset of what is open now: every open Claude Code and Codex session, and every plain terminal. */
export function presetFromOpen(id: string, name: string, open: OpenNow, layout: Panel[] | null): Preset {
  const items: PresetItem[] = [];
  const seen = new Set<string>();
  const add = (folder: string, kind: PresetKind, title: string) => {
    if (!folder || seen.has(`${kind}\0${folder}`)) return;
    seen.add(`${kind}\0${folder}`);
    items.push({ folder, kind, title: cut(title, 60) });
  };
  for (const s of open.sessions) if (s.live) add(s.cwd, s.agent, s.name);
  for (const t of open.terminals) add(t.cwd, "terminal", t.label);
  const cleanName = cut(cleanCommand(name), 80);
  return { id, name: cleanName || "Current windows", items: items.slice(0, MAX_ITEMS), layout };
}
