import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { AppCommand } from "@shared/commands";

/** The macOS menu bar. Terminal commands go to the window, which owns the tabs. */
export function buildMenu(send: (command: AppCommand) => void): Menu {
  const command = (label: string, accelerator: string, name: AppCommand): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => send(name),
  });
  const template: MenuItemConstructorOptions[] = [
    {
      role: "appMenu",
      submenu: [
        { role: "about" },
        { type: "separator" },
        command("Settings…", "CmdOrCtrl+,", "open-settings"),
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Shell",
      submenu: [
        command("Search…", "CmdOrCtrl+K", "open-palette"),
        command("Show Dashboard", "CmdOrCtrl+0", "show-dashboard"),
        command("New Terminal", "CmdOrCtrl+T", "new-terminal"),
        command("Close Terminal", "CmdOrCtrl+W", "close-terminal"),
        { type: "separator" },
        command("Show Next Terminal", "CmdOrCtrl+Shift+]", "next-terminal"),
        command("Show Previous Terminal", "CmdOrCtrl+Shift+[", "previous-terminal"),
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: app.isPackaged
        ? [{ role: "togglefullscreen" }]
        : [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }],
    },
    { role: "windowMenu" },
  ];
  return Menu.buildFromTemplate(template);
}
