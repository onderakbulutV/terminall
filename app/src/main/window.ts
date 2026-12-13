import { join } from "node:path";
import { BrowserWindow, shell } from "electron";

const DEV_URL = process.env.ELECTRON_RENDERER_URL;
const PAGE = join(__dirname, "../renderer/index.html");

/** Whether `url` is the app's own page (the only page that may use the terminals). */
export function isOwnPage(url: string): boolean {
  if (DEV_URL) return url.startsWith(DEV_URL);
  return url.startsWith("file://") && decodeURI(new URL(url).pathname) === PAGE;
}

/** The main window. The page has no Node access: it reaches the app only through the preload's API.
 *  `background`: its colour until the page has loaded (the theme's). */
export function createMainWindow(background = "#0b0d10"): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: background,
    titleBarStyle: "hiddenInset",
    // the window buttons centred in the page's 40px title strip (TitleBar.tsx), with the sidebar button beside them
    trafficLightPosition: { x: 16, y: 13 },
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.once("ready-to-show", () => window.show());

  // links open in the browser; the window itself never leaves the app's page
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isOwnPage(url)) event.preventDefault();
  });

  if (DEV_URL) void window.loadURL(DEV_URL);
  else void window.loadFile(PAGE);
  return window;
}
