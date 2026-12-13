// Carrying out the command field's actions on the app's own terminals and tabs, then saying how it went.
// The terminals are passed in, so this is tested in node.
import { resultNotice, type ActionOutcome, type CommandAction, type CommandNotice } from "@shared/commandBar";
import type { Launch } from "@shared/terminal";
import { launchIn } from "../terminal/launch";

/** What the actions need from the app. */
export interface TerminalHands {
  /** Opens a terminal tab (shown at once); returns its name. */
  open(launch: Launch, name: string): string;
  /** Whether the app has this terminal open. */
  has(id: string): boolean;
  show(id: string): void;
  write(id: string, data: string): void;
  close(id: string): void;
  restart(): void;
}

const CTRL_C = "\x03";

/** Does the action; returns the notices to show (its own first, then how it went). */
export function perform(action: CommandAction, hands: TerminalHands, home: string): CommandNotice[] {
  if (action.type === "none") return [];
  if (action.type === "notice") return [action.notice];
  if (action.type === "restart") {
    hands.restart();
    return [action.notice];
  }
  const outcome = carryOut(action, hands);
  const said = resultNotice(action, outcome, home);
  return said ? [said] : [];
}

function carryOut(action: Exclude<CommandAction, { type: "none" | "notice" | "restart" }>, hands: TerminalHands): ActionOutcome {
  if (action.type === "create") {
    return { ok: true, detail: hands.open(launchIn(action.folder, action.mode), action.title) };
  }
  if (!hands.has(action.terminal)) return { ok: false, detail: `${action.name}'s terminal is no longer open.` };
  if (action.type === "focus") hands.show(action.terminal);
  else if (action.type === "interrupt") hands.write(action.terminal, CTRL_C);
  else hands.close(action.terminal);
  return { ok: true, detail: "" };
}
