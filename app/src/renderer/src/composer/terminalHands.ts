// The app's terminals and tabs, as the command field's actions use them.
import { useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import type { TerminalHands } from "./commandActions";

/** A terminal's name as its tab shows it ("" when it has no tab). */
export function tabName(id: string | null | undefined): string {
  const tab = useTabs.getState().tabs.find((t) => t.id === id);
  return tab ? tab.title || tab.name : "";
}

export const appTerminals: TerminalHands = {
  open: (launch, name) => tabName(terminals.open({ launch, name: name || undefined })),
  has: (id) => terminals.get(id) !== undefined,
  show: (id) => useTabs.getState().select(id),
  write: (id, data) => window.terminall.terminals.write(id, data),
  close: (id) => terminals.close(id),
  restart: () => window.terminall.commandBar.restart(),
};
