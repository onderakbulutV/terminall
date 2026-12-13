// The tabs file (tabs.json in the app's config folder): what the window had open, kept for its next start. While the
// app quits or the page reloads, the window's terminals close one by one; what it saves then is ignored until the
// next page asks for the layout, so those closings never become the layout it opens with.
import { ipcMain } from "electron";
import { cleanTabLayout, TabLayoutChannel, type SavedTabs } from "@shared/tabLayout";
import { readText, toJsonText, writeFileAtomic } from "../core/config/files";

export class TabLayoutStore {
  private frozen = false;

  constructor(private readonly path: string) {}

  /** The layout kept, for the page starting now (it may save again from here). */
  load(): SavedTabs | null {
    this.frozen = false;
    const text = readText(this.path);
    if (typeof text !== "string") return null;
    try { return cleanTabLayout(JSON.parse(text)); } catch { return null; }
  }

  save(raw: unknown): void {
    if (this.frozen) return;
    const layout = cleanTabLayout(raw);
    if (!layout) return;
    try { writeFileAtomic(this.path, toJsonText({ version: 1, ...layout })); } catch { /* kept next time */ }
  }

  /** The window's terminals are about to close with it: keep the layout as it is. */
  freeze(): void {
    this.frozen = true;
  }
}

/** Lets the window load and save its tabs, only from the app's own page. */
export function registerTabLayoutIpc(store: TabLayoutStore, isOwnPage: (url: string) => boolean): void {
  const own = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => isOwnPage(event.senderFrame?.url ?? "");
  ipcMain.handle(TabLayoutChannel.load, (event) => (own(event) ? store.load() : null));
  ipcMain.on(TabLayoutChannel.save, (event, layout: unknown) => { if (own(event)) store.save(layout); });
}
