import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { LibraryChannel, type EntryDraft } from "@shared/library";
import type { TabLabel } from "@shared/presets";
import type { LibraryService } from "./library";

/** Lets the window use the Library and the presets, and only from the app's own page. */
export function registerLibraryIpc(library: LibraryService, isOwnPage: (url: string) => boolean): void {
  const refused = { error: "The Library is only for terminALL's own window." };
  const handle = <A extends unknown[]>(channel: string, run: (...args: A) => unknown) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) =>
      isOwnPage(event.senderFrame?.url ?? "") ? run(...(args as A)) : refused);

  handle(LibraryChannel.view, () => library.view());
  handle(LibraryChannel.save, (draft: EntryDraft) => library.save(draft));
  handle(LibraryChannel.remove, (id: string) => library.remove(id));
  handle(LibraryChannel.preview, (id: string, values: unknown) => library.preview(id, values));
  handle(LibraryChannel.stage, (id: string, values: unknown, sid: string | null) => library.stage(id, values, sid));
  handle(LibraryChannel.chain, (id: string, values: unknown) => library.chain(id, values));
  handle(LibraryChannel.presets, (tabs: TabLabel[]) => library.presetsView(tabs));
  handle(LibraryChannel.presetFromOpen, (name: string, tabs: TabLabel[]) => library.presetFromOpen(name, tabs));
  handle(LibraryChannel.presetDelete, (id: string) => library.presetDelete(id));
  handle(LibraryChannel.presetPlan, (id: string, tabs: TabLabel[]) => library.presetPlan(id, tabs));
}
