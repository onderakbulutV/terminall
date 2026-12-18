import type { ReactNode } from "react";
import { ChatTab } from "../chat/ChatTab";
import { FollowTab } from "../chat/FollowTab";
import { Button } from "../components/Button";
import { BranchIcon, ChatIcon, FilesIcon, NewChatIcon, SideIcon } from "../components/icons";
import { FilesPanel } from "../files/FilesPanel";
import { MenuButton, MenuItem } from "../components/Menu";
import { AgentMark } from "../components/ProviderMark";
import { GitTab } from "../git/GitTab";
import { warn } from "../feedback/feedback";
import { AGENT_NAMES, useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { activeTab, chatTabId, followTabId, useTabs, type SideView } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { terminals } from "../terminal/sessions";
import { useShownWidths } from "./PaneRow";
import { currentSession, newChatPlace, noSessionWhy } from "./sideChat";
import { chatTitle } from "../chat/chatTitle";

type Agent = "claude" | "codex";

/** The side panel's divider, which sits left of its views. */
const DIVIDER = 1;

/** A chat of the side panel's own, in the folder of what the middle shows: started, then shown there. It has no tab
 *  (the sidebar lists it like every chat; choosing it there shows it in the side panel). */
async function startSideChat(agent: Agent): Promise<void> {
  const tab = activeTab(useTabs.getState());
  const folder = tab?.kind === "terminal" ? terminals.get(tab.id)?.cwd
    : tab?.kind === "chat" && tab.chat ? useChats.getState().chats[tab.chat]?.cwd : undefined;
  const place = newChatPlace(tab, folder, useWorkspaces.getState().workspaces, useDashboard.getState().state?.home ?? "~");
  const reply = await window.terminall.chat.start({ agent, cwd: place.cwd, workspace: place.workspace });
  if ("error" in reply) { warn(reply.error); return; }
  useTabs.getState().setSideChat(reply.id);
}

const ICON = "no-drag grid size-7 shrink-0 cursor-pointer place-items-center rounded-md";
const iconLook = (on: boolean) => (on
  ? "bg-accent/15 text-bright shadow-[inset_0_-2px_0_var(--color-accent)]"
  : "text-muted hover:bg-row-hover hover:text-bright");

/** The side panel's part of the title bar: while it is shown, as wide as the panel (so it starts where the panel does)
 *  with its views as icons (Files, Chat, Current session chat, Source Control; the one shown marked), then the button that
 *  hides it; while hidden, only that button. */
export function SideHeader() {
  const open = useTabs((s) => s.sideOpen);
  const view = useTabs((s) => s.sideView);
  const width = useShownWidths().side;
  const show = (v: SideView) => useTabs.getState().showSideView(v);
  const toggle = (
    <button type="button" onClick={() => useTabs.getState().toggleSide()} aria-pressed={open}
      aria-label={open ? "Hide the side panel" : "Show the side panel"} title={`${open ? "Hide" : "Show"} the side panel (⌥⌘B)`}
      className={`${ICON} text-muted hover:bg-row-hover hover:text-bright`}>
      <SideIcon className="size-4" />
    </button>
  );
  if (!open) return <div className="flex shrink-0 items-center px-2">{toggle}</div>;
  return (
    <div role="toolbar" aria-label="Side panel" style={{ width: width + DIVIDER }}
      className="flex shrink-0 items-center gap-1 border-l border-border pr-2 pl-2">
      <button type="button" aria-label="Files" aria-pressed={view === "files"} title="Files"
        onClick={() => show("files")} className={`${ICON} ${iconLook(view === "files")}`}>
        <FilesIcon className="size-4" />
      </button>
      {view === "chat"
        ? (
          <MenuButton align="left" button={({ toggle: openMenu, props }) => (
            <button type="button" aria-label="Chat" aria-pressed title="New chat" onClick={openMenu} {...props} className={`${ICON} ${iconLook(true)}`}>
              <NewChatIcon className="size-4" />
            </button>
          )}>
            <AgentItems />
          </MenuButton>
        )
        : (
          <button type="button" aria-label="Chat" aria-pressed={false} title="Chat" onClick={() => show("chat")} className={`${ICON} ${iconLook(false)}`}>
            <NewChatIcon className="size-4" />
          </button>
        )}
      <button type="button" aria-label="Current session chat" aria-pressed={view === "session"} title="Current session chat"
        onClick={() => show("session")} className={`${ICON} ${iconLook(view === "session")}`}>
        <ChatIcon className="size-4" />
      </button>
      <button type="button" aria-label="Source Control" aria-pressed={view === "git"} title="Source Control"
        onClick={() => show("git")} className={`${ICON} ${iconLook(view === "git")}`}>
        <BranchIcon className="size-4" />
      </button>
      <span className="flex-1" />
      {toggle}
    </div>
  );
}

function AgentItems() {
  return (
    <>
      {(["claude", "codex"] as const).map((agent) => (
        <MenuItem key={agent} icon={<AgentMark agent={agent} className="size-4" />} onClick={() => void startSideChat(agent)}>
          {`New ${AGENT_NAMES[agent]} chat`}
        </MenuItem>
      ))}
    </>
  );
}

/** What the side panel shows for its view. */
export function SideContent() {
  const view = useTabs((s) => s.sideView);
  if (view === "git") return <GitTab tab={{ id: "git:panel", kind: "git", name: "Source Control", title: "", git: { kind: "panel" } }} />;
  if (view === "session") return <SessionView />;
  if (view === "files") return <div className="absolute inset-0 flex flex-col bg-bar pt-3"><FilesPanel /></div>;
  return <ChatView />;
}

/** The side panel's own chat, or how to start one. */
function ChatView() {
  const id = useTabs((s) => s.sideChat);
  const chat = useChats((s) => (id ? s.chats[id] : undefined));
  if (id && chat) return <ChatTab key={id} tab={{ id: chatTabId(id), kind: "chat", name: chatTitle(chat), title: "", chat: id }} />;
  return (
    <Empty icon={<NewChatIcon className="size-8 text-faint" />} text="Start a chat with Claude or Codex here, in the folder of what the middle shows.">
      <div className="flex w-full max-w-56 flex-col gap-2">
        {(["claude", "codex"] as const).map((agent) => (
          <Button key={agent} onClick={() => void startSideChat(agent)} className="w-full justify-center">
            <AgentMark agent={agent} className="size-4" />{`New ${AGENT_NAMES[agent]} chat`}
          </Button>
        ))}
      </div>
    </Empty>
  );
}

/** The Claude Code or Codex session the middle shows, followed as a chat; it follows the middle as you switch tabs. */
function SessionView() {
  const tab = useTabs((s) => activeTab(s));
  const sessions = useDashboard((s) => s.state?.sessions);
  const session = currentSession(tab, sessions);
  if (!session) return <Empty icon={<ChatIcon className="size-8 text-faint" />} text={noSessionWhy(tab)} />;
  return <FollowTab key={session.sid} tab={{ id: followTabId(session.sid), kind: "follow", name: session.name, title: "", sid: session.sid }} />;
}

function Empty({ icon, text, children }: { icon: ReactNode; text: string; children?: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-bg px-8 text-center">
      {icon}
      <p className="max-w-64 text-body text-muted">{text}</p>
      {children}
    </div>
  );
}
