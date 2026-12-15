import { AGENT_NAMES } from "../chat/chatTitle";
import { ChatIcon } from "../components/icons";
import { MenuButton, MenuItem } from "../components/Menu";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { activeTab, followTabId, useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { chatBesideTerminal, followBesideTerminal } from "./beside";
import { sideChatFor } from "./sideChat";

/** The side panel's chat button, for the terminal in the middle: its session followed as a chat here (a second click
 *  hides it), or a new Claude or Codex chat in its folder. */
export function SideChatButton({ className }: { className: string }) {
  const tab = useTabs((s) => activeTab(s));
  const sideId = useTabs((s) => s.sideId);
  const session = useDashboard((s) => (tab ? s.state?.sessions.find((r) => r.live && r.terminal === tab.id) : undefined));
  const home = useDashboard((s) => s.state?.home);
  // a terminal opened without a folder started in the home folder, so a new chat starts there too
  const what = sideChatFor(tab, session, tab?.kind === "terminal" ? terminals.get(tab.id)?.cwd ?? home : undefined);

  if (what.kind === "none") {
    return (
      <button type="button" aria-label="Chat" title={what.why} disabled className={`${className} disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted`}>
        <ChatIcon className="size-4" />
      </button>
    );
  }
  if (what.kind === "follow") {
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
  return (
    <MenuButton button={({ toggle, props }) => (
      <button type="button" aria-label="New chat in this terminal's folder" title="New chat in this terminal's folder" onClick={toggle} {...props} className={className}>
        <ChatIcon className="size-4" />
      </button>
    )}>
      {(["claude", "codex"] as const).map((agent) => (
        <MenuItem key={agent} icon={<AgentMark agent={agent} className="size-4" />}
          onClick={() => void chatBesideTerminal(what.terminal, agent, what.cwd, what.workspace)}>
          {`New ${AGENT_NAMES[agent]} chat`}
        </MenuItem>
      ))}
    </MenuButton>
  );
}
