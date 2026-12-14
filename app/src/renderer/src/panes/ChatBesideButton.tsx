import { useState } from "react";
import type { ChatAgent } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import { IconOnlyButton } from "../components/Button";
import { ChatIcon, NewChatIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { Menu, MenuItem } from "../components/Menu";
import { AGENT_NAMES } from "../store/chats";
import { useTabs, type Tab } from "../store/tabs";
import { chatBesideTerminal, companionOf, followBesideTerminal, isBeside } from "./beside";

/** In a terminal's header: while a Claude Code or Codex session runs in it, that session followed as a chat beside
 *  it; else a new chat in the terminal's folder beside it (Claude or Codex), shown again after that. None when
 *  neither is known. */
export function ChatBesideButton({ tab, cwd, session }: { tab: Tab; cwd?: string; session: SessionRow | null }) {
  const [choosing, setChoosing] = useState(false);
  const shown = useTabs((s) => isBeside(s, tab.id, companionOf(tab.id)));
  if (session) {
    return (
      <IconOnlyButton label={shown ? "Hide the session's chat" : "Follow this session in a chat beside the terminal"} size="sm"
        aria-pressed={shown} onClick={() => followBesideTerminal(tab.id, session.sid, session.name)}>
        <ChatIcon className="size-4" />
      </IconOnlyButton>
    );
  }
  if (!cwd) return null;
  const known = companionOf(tab.id);
  const start = (chosen: ChatAgent) => { setChoosing(false); void chatBesideTerminal(tab.id, chosen, cwd, tab.workspace); };
  const agents: ChatAgent[] = ["claude", "codex"];
  return (
    <span className="relative">
      <IconOnlyButton label={known ? "Show its chat beside the terminal" : "Open a chat in this folder beside the terminal"} size="sm"
        aria-pressed={shown} aria-expanded={choosing} onClick={() => (known ? void chatBesideTerminal(tab.id, "claude", cwd) : setChoosing(!choosing))}>
        <NewChatIcon className="size-4" />
      </IconOnlyButton>
      {choosing && (
        <Menu onClose={() => setChoosing(false)}>
          {agents.map((a) => (
            <MenuItem key={a} icon={<AgentMark agent={a} className="size-4" />} onClick={() => start(a)}>{`New ${AGENT_NAMES[a]} chat here`}</MenuItem>
          ))}
        </Menu>
      )}
    </span>
  );
}
