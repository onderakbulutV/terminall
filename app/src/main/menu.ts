import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { AppCommand } from "@shared/commands";

/** The macOS menu bar. Terminal commands go to the window, which owns the tabs. */
export function buildMenu(send: (command: AppCommand) => void): Menu {
  const command = (label: string, accelerator: string, name: AppCommand): MenuItemConstructorOptions => ({
    label,
    ...(accelerator && { accelerator }),
    click: () => send(name),
  });
  const template: MenuItemConstructorOptions[] = [
    {
      role: "appMenu",
      submenu: [
        { role: "about" },
        command("Check for Updates…", "", "check-updates"),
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
        command("Show Overview", "CmdOrCtrl+0", "show-dashboard"),
        command("New Terminal", "CmdOrCtrl+T", "new-terminal"),
        command("Close Tab", "CmdOrCtrl+W", "close-terminal"),
        { type: "separator" },
        command("Show Next Tab", "CmdOrCtrl+Shift+]", "next-terminal"),
        command("Show Previous Tab", "CmdOrCtrl+Shift+[", "previous-terminal"),
        {
          label: "Show Tab",
          submenu: [
            ...([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => command(`Tab ${n}`, `CmdOrCtrl+${n}`, `select-tab-${n}`)),
            command("Last Tab", "CmdOrCtrl+9", "select-tab-9"),
          ],
        },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        command("Show or Hide Sidebar", "CmdOrCtrl+B", "toggle-sidebar"),
        command("Show or Hide Side Panel", "Alt+CmdOrCtrl+B", "toggle-side-panel"),
        { type: "separator" },
        ...(app.isPackaged
          ? [{ role: "togglefullscreen" } as MenuItemConstructorOptions]
          : [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }] as MenuItemConstructorOptions[]),
      ],
    },
    { role: "windowMenu" },
  ];
  return Menu.buildFromTemplate(template);
}
