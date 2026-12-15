import { AGENT_NAMES, startChat, useChats } from "../store/chats";
import { ChatIcon, NewChatIcon } from "../components/icons";
import { MenuButton, MenuItem } from "../components/Menu";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { activeTab, followTabId, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { terminals } from "../terminal/sessions";
import { followBesideTerminal } from "./beside";
import { newChatPlace, sideChatFor } from "./sideChat";

const OFF = "disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted";

/** The side panel's chat button: the Claude Code or Codex session in the middle's terminal, followed as a chat here
 *  (a second click hides it). Greyed out, with why, when the middle shows no such terminal. */
export function SideChatButton({ className }: { className: string }) {
  const tab = useTabs((s) => activeTab(s));
  const sideId = useTabs((s) => s.sideId);
  const session = useDashboard((s) => (tab ? s.state?.sessions.find((r) => r.live && r.terminal === tab.id) : undefined));
  const what = sideChatFor(tab, session);
  if (what.kind === "none") {
    return (
      <button type="button" aria-label="Follow the terminal's session as a chat" title={what.why} disabled className={`${className} ${OFF}`}>
        <ChatIcon className="size-4" />
      </button>
    );
  }
  const shown = sideId === followTabId(what.sid);
  return (
    <button type="button" aria-label={`Follow ${what.name} as a chat`} aria-pressed={shown}
      title={shown ? `Hide ${what.name}'s chat` : `Follow ${what.name} as a chat here`}
      onClick={() => followBesideTerminal(what.terminal, what.sid, what.name)}
      className={`${className} ${shown ? "bg-row-hover text-bright" : ""}`}>
      <ChatIcon className="size-4" />
    </button>
  );
}

/** The side panel's new-chat button: a Claude or Codex chat of its own, shown here, in the folder of what the
 *  middle shows. */
export function SideNewChatButton({ className }: { className: string }) {
  const start = async (agent: "claude" | "codex") => {
    const tabs = useTabs.getState();
    const tab = activeTab(tabs);
    const folder = tab?.kind === "terminal" ? terminals.get(tab.id)?.cwd
      : tab?.kind === "chat" && tab.chat ? useChats.getState().chats[tab.chat]?.cwd : undefined;
    const place = newChatPlace(tab, folder, useWorkspaces.getState().workspaces, useDashboard.getState().state?.home ?? "~");
    const id = await startChat(agent, place.cwd, place.workspace);
    if (!id) return;
    useTabs.getState().openToSide(id);
    if (tab) useTabs.getState().select(tab.id);           // what was in the middle stays there
    useTabs.getState().focusSide(true);
  };
  return (
    <MenuButton button={({ toggle, props }) => (
      <button type="button" aria-label="New chat" title="New chat" onClick={toggle} {...props} className={className}>
        <NewChatIcon className="size-4" />
      </button>
    )}>
      {(["claude", "codex"] as const).map((agent) => (
        <MenuItem key={agent} icon={<AgentMark agent={agent} className="size-4" />} onClick={() => void start(agent)}>
          {`New ${AGENT_NAMES[agent]} chat`}
        </MenuItem>
      ))}
    </MenuButton>
  );
}
