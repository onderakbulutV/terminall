// Running the command field's commands. Nothing here touches a terminal: each command becomes an action
// the app carries out on its own terminals, then reports with resultNotice. /close takes two steps, like
// every other destructive send: it asks, and Enter on the empty field confirms.
import { resolve } from "node:path";
import { shortPath } from "@shared/format";
import { expandHome } from "../library/preset";
import { HELP_TEXT, isNotice, notice, parseCommand, type CreateMode, type CommandNotice } from "./parse";

export const CLOSE_CONFIRM_TIMEOUT = 30;

/** What a command acts on: the selected row of the sessions table. */
export interface Selection {
  key: string | null;
  name: string;
  /** The row's terminal, when it has one open. */
  terminal: string | null;
  /** Where /create opens new terminals, and what a relative folder is read from. */
  folder: string;
  /** A coding agent's row (Claude Code or Codex), not a plain terminal. */
  isAgent: boolean;
  agent: string;
}

/** What the app should do. */
export type CommandAction =
  | { type: "none" }
  | { type: "notice"; notice: CommandNotice }
  | { type: "restart"; notice: CommandNotice }
  | { type: "create"; mode: CreateMode; folder: string; title: string }
  | { type: "focus"; terminal: string; key: string; name: string }
  | { type: "interrupt"; terminal: string; key: string; name: string }
  | { type: "close"; terminal: string; key: string; name: string };

export interface CommandBarDeps {
  home: string;
  clock: () => number;
  isDir: (path: string) => boolean;
}

interface PendingClose {
  key: string | null;
  terminal: string;
  name: string;
  ts: number;
}

const show = (n: CommandNotice): CommandAction => ({ type: "notice", notice: n });

export class CommandBar {
  /** A /close waiting for Enter on the empty field. */
  private pendingClose: PendingClose | null = null;

  constructor(private readonly deps: CommandBarDeps) {}

  run(raw: string, sel: Selection): CommandAction {
    const cmd = parseCommand(raw);
    if (isNotice(cmd)) return cmd.message ? show(cmd) : { type: "none" };
    if (cmd.name === "help") return show(notice(HELP_TEXT, "information", 15, "terminALL"));
    if (cmd.name === "restart") return { type: "restart", notice: notice("Restarting terminALL…") };
    if (cmd.name === "create") return this.create(cmd.mode, cmd.path, cmd.title, sel.folder);
    if (!sel.terminal) return show(notice("The selected row has no open terminal", "warning"));
    const target = { terminal: sel.terminal, key: sel.key ?? "", name: sel.name };
    if (cmd.name === "focus") return { type: "focus", ...target };
    if (cmd.name === "interrupt") return { type: "interrupt", ...target };
    return this.askToClose(sel, sel.terminal);
  }

  /** Enter on the empty command field: closes the terminal a /close is waiting on. */
  confirm(sel: Selection): CommandAction {
    const p = this.pendingClose;
    if (!p) return { type: "none" };
    this.pendingClose = null;
    if (this.deps.clock() - p.ts > CLOSE_CONFIRM_TIMEOUT) {
      return show(notice("The /close confirmation expired — nothing was closed. Run /close again.", "warning"));
    }
    if (sel.key !== p.key) {
      return show(notice("The selection changed — nothing was closed. Select the row and run /close again.", "warning"));
    }
    return { type: "close", terminal: p.terminal, key: p.key ?? "", name: p.name };
  }

  /** Esc: drops a waiting /close. */
  cancel(): CommandNotice | null {
    if (!this.pendingClose) return null;
    const { name } = this.pendingClose;
    this.pendingClose = null;
    return notice(`/close cancelled — ${name} stays open.`);
  }

  isClosePending(): boolean {
    return this.pendingClose !== null;
  }

  private askToClose(sel: Selection, terminal: string): CommandAction {
    this.pendingClose = { key: sel.key, terminal, name: sel.name, ts: this.deps.clock() };
    const agent = sel.agent.charAt(0).toUpperCase() + sel.agent.slice(1).toLowerCase();
    const what = sel.isAgent ? `${agent} stops and its terminal closes` : "its running program stops and the terminal closes";
    return show(notice(`Close ${sel.name} (${terminal})? ${what}. Press Enter on the empty command field to confirm · `
      + "Esc: cancel", "warning", 8));
  }

  private create(mode: CreateMode, path: string | null, title: string, folder: string): CommandAction {
    const target = path ? resolve(folder, expandHome(path, this.deps.home)) : folder;
    if (!this.deps.isDir(target)) return show(notice(`Folder not found: ${target}`, "error"));
    return { type: "create", mode, folder: target, title };
  }
}

/** How a carried-out action went: ok, and the new terminal's id or the reason it failed. */
export interface ActionOutcome {
  ok: boolean;
  detail: string;
}

/** The notice to show once the app has carried out an action (null: nothing to say). */
export function resultNotice(action: CommandAction, outcome: ActionOutcome, home: string): CommandNotice | null {
  const { ok, detail } = outcome;
  switch (action.type) {
    case "create": {
      if (!ok) return notice(`Could not open: ${detail}`, "error", 6);
      const kind = action.mode === "claude" ? "Claude session" : "terminal";
      return notice(`★ New ${kind} opened: ${detail} · ${shortPath(action.folder, home)}`, "information", 6);
    }
    case "interrupt":
      return ok ? notice(`⌃C sent to ${action.name}`) : notice(detail, "error");
    case "close":
      return ok ? notice(`■ Closed ${action.name} (${action.terminal})`)
        : notice(`Could not close ${action.name}: ${detail}`, "error", 8);
    case "focus":
      return ok ? null : notice(detail, "error");
    default:
      return null;
  }
}
