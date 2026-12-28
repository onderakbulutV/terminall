// The command field ("Terminall command"): the actions a command becomes, the notices it shows, and the calls
// the window makes. The main process parses and checks each command (core/commands); the window, which owns
// the tabs, carries the action out and reports how it went with resultNotice.
import { agentShort, type StartKind } from "./agents";
import { shortPath } from "./format";

export type Severity = "information" | "warning" | "error";

/** A message for the user. */
export interface CommandNotice {
  message: string;
  severity: Severity;
  /** Seconds it stays up. */
  timeout: number;
  title?: string;
}

export const notice = (message: string, severity: Severity = "information", timeout = 4, title?: string): CommandNotice =>
  (title === undefined ? { message, severity, timeout } : { message, severity, timeout, title });

export type CreateMode = StartKind;

/** What a command acts on: the selected row of the sessions table. */
export interface Selection {
  key: string | null;
  name: string;
  /** The row's terminal, when it has one open. */
  terminal: string | null;
  /** How that terminal is named for the user; "" names none (the app's tab already shows the row's name); the
   *  terminal itself when not given. */
  label?: string;
  /** Where /create opens new terminals, and what a relative folder is read from. */
  folder: string;
  /** A coding agent's row (Claude Code or Codex), not a plain terminal. */
  isAgent: boolean;
  agent: string;
}

interface Target {
  terminal: string;
  key: string;
  name: string;
  label?: string;
}

/** What the app should do. */
export type CommandAction =
  | { type: "none" }
  | { type: "notice"; notice: CommandNotice }
  | { type: "restart"; notice: CommandNotice }
  | { type: "create"; mode: CreateMode; folder: string; title: string }
  | ({ type: "focus" } & Target)
  | ({ type: "interrupt" } & Target)
  | ({ type: "close" } & Target);

/** How a carried-out action went: ok, and the new terminal's name or the reason it failed. */
export interface ActionOutcome {
  ok: boolean;
  detail: string;
}

/** " (ttys004)" after a row's name in the /close wording: the terminal as the user knows it, or nothing. */
export const terminalSuffix = (terminal: string, label?: string): string =>
  (label === undefined ? ` (${terminal})` : label ? ` (${label})` : "");

const created = (mode: CreateMode): string => (mode === "terminal" ? "terminal" : `${agentShort(mode)} session`);

/** The notice to show once the app has carried out an action (null: nothing to say). */
export function resultNotice(action: CommandAction, outcome: ActionOutcome, home: string): CommandNotice | null {
  const { ok, detail } = outcome;
  switch (action.type) {
    case "create":
      if (!ok) return notice(`Could not open: ${detail}`, "error", 6);
      return notice(`★ New ${created(action.mode)} opened: ${detail} · ${shortPath(action.folder, home)}`, "information", 6);
    case "interrupt":
      return ok ? notice(`⌃C sent to ${action.name}`) : notice(detail, "error");
    case "close":
      return ok ? notice(`■ Closed ${action.name}${terminalSuffix(action.terminal, action.label)}`)
        : notice(`Could not close ${action.name}: ${detail}`, "error", 8);
    case "focus":
      return ok ? null : notice(detail, "error");
    default:
      return null;
  }
}

/** A /close waiting for Enter on the empty command field: the row it is for. */
export interface PendingCloseView {
  key: string | null;
  name: string;
}

/** What the command field gets back: the action to carry out, and the /close still waiting after it. */
export interface CommandReply {
  action: CommandAction;
  pending: PendingCloseView | null;
}

/** A line Tab completion offers: the whole line, and what the list shows. */
export interface Completion {
  value: string;
  label: string;
}

export const CommandBarChannel = {
  run: "command-bar:run",
  confirm: "command-bar:confirm",
  cancel: "command-bar:cancel",
  complete: "command-bar:complete",
  restart: "command-bar:restart",
} as const;

/** What the window's command field asks the main process. `sid`: the selected row. */
export interface CommandBarApi {
  /** Enter with text in the field. */
  run(text: string, sid: string | null): Promise<CommandReply>;
  /** Enter on the empty field: confirms a waiting /close (none: nothing waits). */
  confirm(sid: string | null): Promise<CommandReply>;
  /** Esc: drops a waiting /close, with the notice that says so (null: none was waiting). */
  cancel(): Promise<CommandNotice | null>;
  /** Tab: every line the text can be completed to. */
  complete(text: string, sid: string | null): Promise<Completion[]>;
  /** Restarts terminALL. */
  restart(): void;
}
