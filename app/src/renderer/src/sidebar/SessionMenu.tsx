import { useState, type MouseEvent, type ReactNode } from "react";
import type { SessionRow } from "@shared/dashboard";
import { folderName } from "@shared/workspaces";
import { AddFolderIcon, CloseIcon, TerminalIcon } from "../components/icons";
import { useWorkspaces } from "../store/workspaces";
import { resumeIdOf } from "./continueHere";
import { Menu, MenuItem } from "../components/Menu";
import { closeSessionHere, continueInApp } from "./sessionActions";

/** What a right click on a session running outside the app offers: continue it in a tab here, and (when no workspace
 *  holds it) make a workspace of its folder. */
export function sessionMenuItems(row: SessionRow, canAddFolder: boolean, close: () => void): ReactNode[] {
  const items: ReactNode[] = [];
  if (resumeIdOf(row)) {
    items.push(
      <MenuItem key="continue" icon={<TerminalIcon className="size-4" />}
        onClick={() => { close(); void continueInApp(row, useWorkspaces.getState().workspaces); }}>
        Continue in terminALL
      </MenuItem>,
    );
  }
  if (canAddFolder && row.cwd) {
    items.push(
      <MenuItem key="workspace" icon={<AddFolderIcon className="size-4" />}
        onClick={() => { close(); void useWorkspaces.getState().addPath(row.cwd); }}>
        Add {folderName(row.cwd)} as a workspace
      </MenuItem>,
    );
  }
  return items;
}

/** The entry that closes an open session (after asking); none for a closed one. */
export function closeSessionItems(row: SessionRow, close: () => void): ReactNode[] {
  if (!row.live) return [];
  return [
    <MenuItem key="close" danger icon={<CloseIcon className="size-4" />} onClick={() => { close(); void closeSessionHere(row); }}>
      Close session
    </MenuItem>,
  ];
}

/** A right-click menu for a row: `items` builds its entries (none: the right click does nothing). */
export function useRowMenu(items: (close: () => void) => ReactNode[]) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = () => setAt(null);
  const entries = items(close);
  const onContextMenu = (e: MouseEvent) => {
    if (!entries.length) return;
    e.preventDefault();
    setAt({ x: e.clientX, y: e.clientY });
  };
  const menu = at && entries.length ? <Menu at={at} onClose={close}>{entries}</Menu> : null;
  return { onContextMenu, menu };
}
