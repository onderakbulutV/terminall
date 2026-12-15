import { fileSessions, useFileStates } from "../files/fileSessions";
import { useState, type DragEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDashboard } from "../store/dashboard";
import { fitsSide, stripTabs, type Tab, useTabs } from "../store/tabs";
import { setTabDragImage, TAB_DRAG_TYPE, useTabDrag } from "../panes/tabDrag";
import { dropIndex } from "../panes/tabOrder";
import { Menu, MenuItem } from "./Menu";
import { terminals } from "../terminal/sessions";
import { ChatIcon, CloseIcon, PlusIcon, SideIcon, TerminalIcon, ToMiddleIcon } from "./icons";
import { chatBesideTerminal, followBesideTerminal, toggleTerminalBeside } from "../panes/beside";
import { AgentMark } from "./ProviderMark";
import { tabLook } from "./tabLook";
import { askToChoose, askToConfirm } from "../dialogs/confirm";
import { closeQuestion } from "../terminal/closeQuestion";
import { AGENT_NAMES, useChats } from "../store/chats";

/** Closes a tab (a terminal's ends its shell too, a chat's ends the chat, which stays in the sidebar); a terminal
 *  with a session still running in it, or a busy chat, asks first. A chat's terminal beside it stays open. */
export async function closeTab(tab: Tab): Promise<void> {
  const chat = tab.kind === "chat" && tab.chat ? useChats.getState().chats[tab.chat] : undefined;
  const question = closeQuestion(tab, useDashboard.getState().state?.sessions ?? [], chat?.status);
  if (question && !(await askToConfirm(question))) return;
  const file = tab.kind === "file" ? fileSessions.get(tab.id) : undefined;
  if (file?.dirty) {
    const choice = await askToChoose({ title: `Do you want to save the changes you made to ${tab.name}?`,
      body: "Your changes will be lost if you don't save them.", confirm: "Save", other: "Don't Save" });
    if (choice === "cancel") return;
    if (choice === "confirm") {
      await file.save(false);
      if (file.dirty) return;
    }
  }
  fileSessions.close(tab.id);
  if (tab.kind === "terminal") terminals.close(tab.id);
  else {
    if (tab.chat) void window.terminall.chat.close(tab.chat);
    useTabs.getState().remove(tab.id);
  }
}

/** The middle's tabs along the top, in the order you put them (drag one to move it, or onto the right of the middle
 *  to open it to the side; right-click for the same), with New terminal at the end. The side panel's tab is in the
 *  side panel's own strip (SideTabBar). */
export function TabStrip() {
  const tabs = useTabs(useShallow((s) => stripTabs(s.tabs, s.sideTabs)));
  const activeId = useTabs((s) => s.activeId);
  const sideFocused = useTabs((s) => s.sideFocused);
  const select = useTabs((s) => s.select);
  const rows = useDashboard((s) => s.state?.sessions);
  const tabIds = useTabs(useShallow((s) => s.tabs.map((t) => t.id)));
  const chats = useChats((s) => s.chats);
  const dragging = useTabDrag((s) => s.dragging);
  const [mark, setMark] = useState<{ id: string; after: boolean } | null>(null);
  const [menu, setMenu] = useState<{ tab: Tab; at: { x: number; y: number } } | null>(null);

  const end = () => { useTabDrag.getState().set(null); setMark(null); };
  // the line shows where it lands; the drop works it out again from the event itself
  const over = (e: DragEvent<HTMLDivElement>, id: string) => {
    if (!e.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const after = e.clientX > box.left + box.width / 2;
    if (mark?.id !== id || mark.after !== after) setMark({ id, after });
  };
  const drop = (e: DragEvent<HTMLDivElement>, id: string) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const moved = e.dataTransfer.getData(TAB_DRAG_TYPE);
    if (moved) useTabs.getState().move(moved, dropIndex(tabs.map((t) => t.id), moved, id, e.clientX > box.left + box.width / 2));
    end();
  };

  return (
    <div className="flex min-w-0 flex-1 items-stretch">
      <div role="tablist" aria-label="Open tabs" className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          const { label, icon, hint } = tabLook(tab, rows, chats, tabIds);
          // the tab you are in is marked; the one shown in the middle while you are in the side panel, more quietly
          const current = tab.id === activeId && !sideFocused;
          const shown = tab.id === activeId;
          const line = mark?.id === tab.id ? (mark.after ? "shadow-[inset_-2px_0_0_var(--color-accent)]" : "shadow-[inset_2px_0_0_var(--color-accent)]") : "";
          return (
            <div key={tab.id} draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
                e.dataTransfer.effectAllowed = "move";
                setTabDragImage(e, e.currentTarget, label);
                useTabDrag.getState().set(tab.id);
              }}
              onDragEnd={end} onDragOver={(e) => over(e, tab.id)} onDrop={(e) => drop(e, tab.id)}
              onDragLeave={() => { if (mark?.id === tab.id) setMark(null); }}
              onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); void closeTab(tab); } }}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ tab, at: { x: e.clientX, y: e.clientY } }); }}
              className={`no-drag group flex max-w-56 min-w-0 items-center border-r border-border text-xs ${line} ${dragging === tab.id ? "opacity-40" : ""} ${
                current ? "border-t-2 border-t-accent bg-bg text-bright" : shown ? "border-t-2 border-t-border-focus bg-bg/60 text-text" : "border-t-2 border-t-transparent text-muted hover:text-bright"}`}>
              <button type="button" role="tab" aria-selected={shown} title={hint} onClick={() => select(tab.id)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 pr-1 pl-3">
                <span className="shrink-0 text-muted">{icon}</span>
                <span className="truncate">{label}</span>
              </button>
              <TabClose tab={tab} label={label} shown={shown} title="Close (⌘W)" />
            </div>
          );
        })}
      </div>
      <button type="button" aria-label="New terminal" title="New terminal (⌘T)" onClick={() => terminals.open()}
        className="no-drag grid w-9 shrink-0 cursor-pointer place-items-center text-muted hover:bg-row-hover hover:text-bright">
        <PlusIcon />
      </button>
      {menu && <TabMenu tab={menu.tab} at={menu.at} close={() => setMenu(null)} />}
    </div>
  );
}

/** A right click on a tab: open it to the side or bring it back to the middle, or close it. */
function TabMenu({ tab, at, close }: { tab: Tab; at: { x: number; y: number }; close(): void }) {
  const tabs = useTabs.getState();
  const side = tabs.sideTabs.includes(tab.id);
  const session = tab.kind === "terminal" ? useDashboard.getState().state?.sessions.find((r) => r.live && r.terminal === tab.id) : undefined;
  const cwd = tab.kind === "terminal" ? terminals.get(tab.id)?.cwd : undefined;
  const chat = tab.kind === "chat" && tab.chat ? useChats.getState().chats[tab.chat] : undefined;
  const run = (action: () => void) => () => { close(); action(); };
  return (
    <Menu at={at} onClose={close}>
      {side
        ? <MenuItem icon={<ToMiddleIcon className="size-4" />} onClick={run(() => tabs.toMiddle(tab.id))}>Show in the middle</MenuItem>
        : <MenuItem icon={<SideIcon className="size-4" />} disabled={!fitsSide(tab) || tabs.tabs.length < 2}
            onClick={run(() => tabs.openToSide(tab.id))}>{fitsSide(tab) ? "Open to the side" : "Open to the side (needs the middle's room)"}</MenuItem>}
      {tabs.sideOpen && (
        <MenuItem icon={<SideIcon className="size-4" />} onClick={run(() => tabs.setSideOpen(false))}>Hide the side panel</MenuItem>
      )}
      {session && (
        <MenuItem icon={<ChatIcon className="size-4" />} onClick={run(() => followBesideTerminal(tab.id, session.sid, session.name))}>
          Follow as a chat beside it
        </MenuItem>
      )}
      {tab.kind === "terminal" && !session && cwd && (["claude", "codex"] as const).map((a) => (
        <MenuItem key={a} icon={<AgentMark agent={a} className="size-4" />} onClick={run(() => void chatBesideTerminal(tab.id, a, cwd, tab.workspace))}>
          {`New ${AGENT_NAMES[a]} chat beside it`}
        </MenuItem>
      ))}
      {chat && (
        <MenuItem icon={<TerminalIcon className="size-4" />} onClick={run(() => toggleTerminalBeside(tab.id, chat.cwd, chat.workspace))}>
          Show a terminal beside it
        </MenuItem>
      )}
      <MenuItem icon={<CloseIcon className="size-4" />} onClick={run(() => void closeTab(tab))}>Close tab</MenuItem>
    </Menu>
  );
}

// A file with unsaved changes shows a dot in place of its close button until the tab is hovered, as editors do.
export function TabClose({ tab, label, shown, title }: { tab: Tab; label: string; shown: boolean; title: string }) {
  const dirty = useFileStates((s) => s.files[tab.id]?.dirty ?? false);
  return (
    <button type="button" aria-label={dirty ? `Close ${label}, which has unsaved changes` : `Close ${label}`} title={title} onClick={() => void closeTab(tab)}
      className={`mr-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright focus-visible:opacity-100 ${
        shown || dirty ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
      {dirty ? (
        <>
          <span className="size-2 rounded-full bg-text group-hover:hidden" />
          <CloseIcon className="hidden group-hover:block" />
        </>
      ) : <CloseIcon />}
    </button>
  );
}
