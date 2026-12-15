import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import type { Launch, TerminalApi } from "@shared/terminal";
import { routeOutput } from "./outputRouter";
import { terminalTheme } from "./theme";

/**
 * One terminal on the page: an xterm.js view joined to its shell in the main process. It lives outside
 * React, so a re-render (or React's double mount in development) never opens a second shell.
 */
export class TerminalSession {
  private readonly term: Terminal;
  private readonly fitAddon = new FitAddon();
  private readonly stopListening: () => void;
  private started = false;

  constructor(
    readonly id: string,
    private readonly api: TerminalApi,
    onTitle: (title: string) => void,
    /** Where its shell opens and the agent it starts there (none: a plain shell in the home folder). */
    private readonly launch?: Launch,
    /** ms to wait before its shell starts (terminals opened together start one after another). */
    private readonly startDelay = 0,
  ) {
    this.term = new Terminal({
      fontFamily: '"SF Mono", Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.3,
      cursorBlink: true,
      macOptionIsMeta: true,
      scrollback: 10_000,
      theme: terminalTheme,
    });
    this.term.loadAddon(this.fitAddon);
    this.term.onData((data) => api.write(id, data));
    this.term.onResize((size) => api.resize(id, size));
    this.term.onTitleChange(onTitle);
    this.stopListening = routeOutput(api, id, (data) => this.term.write(data));
  }

  /** The folder its shell opened in, when it was given one. */
  get cwd(): string | undefined {
    return this.launch?.cwd;
  }

  /** How it was opened: its folder, and the agent started in it (continuing a session, maybe). */
  get launchedWith(): Launch {
    return this.launch ?? {};
  }

  /** Shows the terminal in `parent`; the first time, its shell starts at the size that fits. */
  mount(parent: HTMLElement): void {
    if (this.term.element) {
      if (this.term.element.parentElement !== parent) parent.append(this.term.element);
    } else {
      this.term.open(parent);
    }
    this.fit();
    if (!this.started) {
      this.started = true;
      const start = () => this.api.open(this.id, { cols: this.term.cols, rows: this.term.rows }, this.launch).catch(() => {
        this.term.write("\r\nterminALL couldn't start your shell. Close this tab and open a new one (⌘T).\r\n");
      });
      if (this.startDelay > 0) setTimeout(start, this.startDelay);
      else void start();
    }
  }

  /** Fits the terminal to its box (only while it is shown: a hidden box has no size). */
  fit(): void {
    if (this.term.element?.offsetParent) this.fitAddon.fit();
  }

  focus(): void {
    this.term.focus();
  }

  /** Types a message into the program running in it, as a paste (so its lines stay one message), then Return. */
  type(text: string): void {
    this.term.paste(text);
    setTimeout(() => this.api.write(this.id, "\r"), 80);    // after the paste has arrived
  }

  /** New colours (Settings › Appearance). */
  setTheme(theme: ITheme): void {
    this.term.options.theme = theme;
  }

  dispose(): void {
    this.stopListening();
    this.term.dispose();
  }
}
