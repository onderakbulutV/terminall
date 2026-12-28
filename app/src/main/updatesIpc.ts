// terminALL's updates on this Mac: Electron's updater, the list of releases over the network, and the page's calls.
import { accessSync, constants } from "node:fs";
import { dirname } from "node:path";
import { app, autoUpdater, ipcMain, net } from "electron";
import { UpdateChannel } from "@shared/updates";
import { Updates, type Installer } from "./updates";

const FEED_BYTES = 100_000, FEED_MS = 20_000;

/** Reads the list of releases, telling nothing about this Mac but that a terminALL asks. */
async function readFeed(url: string): Promise<unknown> {
  const reply = await net.fetch(url, { headers: { "User-Agent": "terminALL" }, credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(FEED_MS) });
  if (reply.status === 404) return null;                       // a release without one
  if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`);
  const text = await reply.text();
  if (text.length > FEED_BYTES) throw new Error("The list of releases is too long.");
  return JSON.parse(text);
}

/** `quit`: ends what is running, then calls back; not at all when you keep the app open. */
const squirrel = (quit: (then: () => void) => void): Installer => ({
  download: (url) => new Promise((resolve, reject) => {
    const done = (then: () => void) => {
      autoUpdater.off("error", failed).off("update-not-available", none).off("update-downloaded", ready);
      then();
    };
    const failed = (e: Error) => done(() => reject(e));
    const none = () => done(() => reject(new Error("The newer version isn't there any more.")));
    const ready = () => done(resolve);
    autoUpdater.on("error", failed).on("update-not-available", none).on("update-downloaded", ready);
    try {
      autoUpdater.setFeedURL({ url, serverType: "json" });
      autoUpdater.checkForUpdates();
    } catch (e) {
      failed(e as Error);
    }
  }),
  restart: () => quit(() => autoUpdater.quitAndInstall()),
});

/** The app's own .app can't be replaced: it runs from a disk image, from where macOS keeps a download it hasn't moved,
 *  or in a folder you can't write to. */
function fixedInPlace(executable: string): boolean {
  const bundle = /^(.*?\.app)\//.exec(executable)?.[1] ?? "";
  if (!bundle || bundle.startsWith("/Volumes/") || bundle.includes("/AppTranslocation/")) return true;
  try {
    accessSync(dirname(bundle), constants.W_OK);
    accessSync(bundle, constants.W_OK);
    return false;
  } catch {
    return true;
  }
}

export function registerUpdates({ isOwnPage, send, demo, automatic, quit }: {
  isOwnPage: (url: string) => boolean; send: (channel: string, ...args: unknown[]) => void; demo: boolean;
  automatic: () => boolean; quit: (then: () => void) => void;
}): Updates {
  const updates = new Updates({ current: app.getVersion(), on: app.isPackaged && !demo, byHand: fixedInPlace(process.execPath), automatic,
    feed: readFeed, installer: squirrel(quit), changed: (state) => send(UpdateChannel.state, state) });
  const own = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => isOwnPage(event.senderFrame?.url ?? "");
  ipcMain.handle(UpdateChannel.state, (event) => (own(event) ? updates.now : null));
  ipcMain.handle(UpdateChannel.check, (event) => (own(event) ? updates.check() : ""));
  ipcMain.handle(UpdateChannel.download, (event) => (own(event) ? updates.download() : ""));
  ipcMain.on(UpdateChannel.restart, (event) => { if (own(event)) updates.restart(); });
  updates.start();
  return updates;
}
