import type { ITheme } from "@xterm/xterm";
import type { Launch, TerminalApi } from "@shared/terminal";
import { useTabs } from "../store/tabs";
import { TerminalSession } from "./TerminalSession";
import { terminalTheme } from "./theme";

/** How a terminal opens: where and with which agent, its tab's name, and whether its tab is shown at once. */
export interface OpenOptions {
  launch?: Launch;
  name?: string;
  /** Opens its tab without showing it (the dashboard stays in front). */
  background?: boolean;
  /** The workspace it is opened from (its tab is listed under it). */
  workspace?: string;
}

/** The page's terminals: opening and ending them keeps the tabs, the views and the shells in step. */
export class Terminals {
  private readonly sessions = new Map<string, TerminalSession>();
  /** What to do when a terminal shown outside the tabs ends (its panel closes). */
  private readonly endings = new Map<string, () => void>();
  private theme: ITheme = terminalTheme;

  constructor(private readonly api: TerminalApi) {
    // a shell that ends by itself (exit, or killed) takes its tab with it
    api.onExit((id) => this.forget(id));
  }

  /** Opens a terminal in a new tab; returns its id. */
  open(options: OpenOptions = {}): string {
    const id = this.create(options.launch, (title) => useTabs.getState().rename(id, title));
    useTabs.getState().add(id, options.name, options.background, options.workspace);
    return id;
  }

  /** Opens a terminal shown outside the tabs (beside a chat); `ended` runs when its shell ends. Returns its id. */
  openBeside(launch: Launch, ended: () => void): string {
    const id = this.create(launch, () => undefined);
    this.endings.set(id, ended);
    return id;
  }

  private create(launch: Launch | undefined, onTitle: (title: string) => void): string {
    const id = crypto.randomUUID();
    const session = new TerminalSession(id, this.api, onTitle, launch);
    session.setTheme(this.theme);
    this.sessions.set(id, session);
    return id;
  }

  close(id: string): void {
    this.api.close(id);
    this.forget(id);
  }

  /** Every terminal's colours, now and for those opened later (Settings › Appearance). */
  setTheme(theme: ITheme): void {
    this.theme = theme;
    for (const session of this.sessions.values()) session.setTheme(theme);
  }

  get(id: string): TerminalSession | undefined {
    return this.sessions.get(id);
  }

  private forget(id: string): void {
    this.sessions.get(id)?.dispose();
    this.sessions.delete(id);
    useTabs.getState().remove(id);
    const ended = this.endings.get(id);
    this.endings.delete(id);
    ended?.();
  }
}

export const terminals = new Terminals(window.terminall.terminals);
