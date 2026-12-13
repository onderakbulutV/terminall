// The command field in the main process: one CommandBar (it remembers a /close waiting for its second Enter),
// fed with the selected row as the dashboard's thread knows it. It only decides: the window carries out the
// action on its tabs.
import type { CommandAction, CommandNotice, CommandReply, Completion, Selection } from "@shared/commandBar";
import type { RowInfo } from "@shared/openNow";
import { CommandBar } from "../core/commands/commandBar";
import { complete, displayName } from "../core/commands/completion";
import { problemText } from "@shared/problems";

export interface CommandBarDeps {
  home: string;
  isDir(path: string): boolean;
  row(sid: string): Promise<RowInfo | null>;
  clock?: () => number;
}

export class CommandBarService {
  private readonly bar: CommandBar;

  constructor(private readonly deps: CommandBarDeps) {
    this.bar = new CommandBar({ home: deps.home, isDir: deps.isDir, clock: deps.clock ?? (() => Date.now() / 1000) });
  }

  /** Enter with text: "" or "/" alone only confirms a waiting /close, as an empty field does. */
  async run(text: string, sid: string | null): Promise<CommandReply> {
    const raw = String(text ?? "").trim();
    if (!raw || raw === "/") return this.confirm(sid);
    return this.reply(await this.safely(async () => this.bar.run(raw, await this.selection(sid))));
  }

  async confirm(sid: string | null): Promise<CommandReply> {
    if (!this.bar.isClosePending()) return this.reply({ type: "none" });
    return this.reply(await this.safely(async () => this.bar.confirm(await this.selection(sid))));
  }

  cancel(): CommandNotice | null {
    return this.bar.cancel();
  }

  async complete(text: string, sid: string | null): Promise<Completion[]> {
    const { folder } = await this.selection(sid).catch(() => this.nothingSelected(null));
    return complete(String(text ?? ""), folder, this.deps.home).map((value) => ({ value, label: displayName(value) }));
  }

  private reply(action: CommandAction): CommandReply {
    return { action, pending: this.bar.waiting() };
  }

  /** A command whose row couldn't be looked up says so, rather than failing out of sight. */
  private async safely(run: () => Promise<CommandAction>): Promise<CommandAction> {
    try {
      return await run();
    } catch (e) {
      const why = problemText(e);
      return { type: "notice", notice: { message: `The command couldn't run: ${why}`, severity: "error", timeout: 6 } };
    }
  }

  /** The selected row: its name, terminal and folder (the home folder when it has none that exists). Its terminal
   *  goes unnamed: the app's tab already shows the row's name. */
  private async selection(sid: string | null): Promise<Selection> {
    const key = sid ? String(sid) : null;
    const row = key ? await this.deps.row(key) : null;
    if (!row) return this.nothingSelected(key);
    return {
      key, name: row.name, terminal: row.terminal, label: "",
      folder: row.cwd && this.deps.isDir(row.cwd) ? row.cwd : this.deps.home, isAgent: true, agent: row.agent,
    };
  }

  private nothingSelected(key: string | null): Selection {
    return { key, name: "", terminal: null, folder: this.deps.home, isAgent: false, agent: "" };
  }
}
