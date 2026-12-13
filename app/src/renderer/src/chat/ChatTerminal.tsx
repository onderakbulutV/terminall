import { useRef, type PointerEvent } from "react";
import { folderName } from "@shared/workspaces";
import { IconOnlyButton } from "../components/Button";
import { CloseIcon, TerminalIcon } from "../components/icons";
import { TerminalView } from "../components/TerminalView";
import { PANEL_MIN, useChatPanels } from "./chatPanel";

/** The room the conversation keeps beside the panel. */
const CHAT_MIN = 360;

/** The terminal beside a chat, on the right of its tab, with a divider to drag its width. */
export function ChatTerminal({ chat, cwd }: { chat: string; cwd: string }) {
  const panel = useChatPanels((s) => s.panels[chat]);
  const width = useChatPanels((s) => s.width);
  const self = useRef<HTMLDivElement>(null);
  if (!panel?.shown) return null;

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const row = self.current?.parentElement;
    if (!row) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const right = row.getBoundingClientRect().right;
    const most = Math.max(PANEL_MIN, row.clientWidth - CHAT_MIN);
    const move = (m: globalThis.PointerEvent) => useChatPanels.getState().setWidth(Math.min(most, Math.max(PANEL_MIN, right - m.clientX)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <>
      <div role="separator" aria-orientation="vertical" aria-label="Drag to resize the terminal" onPointerDown={drag}
        className="w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-left-1 before:w-2 hover:bg-accent relative" />
      <div ref={self} className="flex min-w-0 shrink-0 flex-col" style={{ width }}>
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border pr-2 pl-4">
          <TerminalIcon className="size-4 shrink-0 text-muted" />
          <span className="text-title text-bright">Terminal</span>
          <span className="min-w-0 truncate text-body text-muted" title={cwd}>{folderName(cwd)}</span>
          <span className="flex-1" />
          <IconOnlyButton label="Hide the terminal" size="sm" onClick={() => useChatPanels.getState().toggle(chat, cwd)}>
            <CloseIcon className="size-4" />
          </IconOnlyButton>
        </header>
        <div className="relative min-h-0 flex-1">
          <TerminalView id={panel.terminal} active />
        </div>
      </div>
    </>
  );
}
