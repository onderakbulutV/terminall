import type { TerminalApi } from "@shared/terminal";
import { useTabs } from "../store/tabs";
import { TerminalSession } from "./TerminalSession";

/** The page's terminals: opening and ending them keeps the tabs, the views and the shells in step. */
export class Terminals {
  private readonly sessions = new Map<string, TerminalSession>();

  constructor(private readonly api: TerminalApi) {
    // a shell that ends by itself (exit, or killed) takes its tab with it
    api.onExit((id) => this.forget(id));
  }

  open(): void {
    const id = crypto.randomUUID();
    this.sessions.set(id, new TerminalSession(id, this.api, (title) => useTabs.getState().rename(id, title)));
    useTabs.getState().add(id);
  }

  close(id: string): void {
    this.api.close(id);
    this.forget(id);
  }

  get(id: string): TerminalSession | undefined {
    return this.sessions.get(id);
  }

  private forget(id: string): void {
    this.sessions.get(id)?.dispose();
    this.sessions.delete(id);
    useTabs.getState().remove(id);
  }
}

export const terminals = new Terminals(window.terminall.terminals);
