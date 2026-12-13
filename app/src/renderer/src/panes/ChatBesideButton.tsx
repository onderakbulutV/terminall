import { useState } from "react";
import type { ChatAgent } from "@shared/chat";
import { IconOnlyButton } from "../components/Button";
import { NewChatIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { Menu, MenuItem } from "../sidebar/Menu";
import { AGENT_NAMES } from "../store/chats";
import { useTabs, type Tab } from "../store/tabs";
import { chatBesideTerminal, companionOf, isBeside } from "./beside";

/** In a terminal's header: a chat in the terminal's folder beside it, started the first time (with Claude or Codex,
 *  the agent running in the terminal first) and shown again after that. None when the folder isn't known. */
export function ChatBesideButton({ tab, cwd, agent }: { tab: Tab; cwd?: string; agent?: ChatAgent }) {
  const [choosing, setChoosing] = useState(false);
  const shown = useTabs((s) => isBeside(s, tab.id, companionOf(tab.id)));
  if (!cwd) return null;
  const known = companionOf(tab.id);
  const start = (chosen: ChatAgent) => { setChoosing(false); void chatBesideTerminal(tab.id, chosen, cwd, tab.workspace); };
  const agents: ChatAgent[] = agent === "codex" ? ["codex", "claude"] : ["claude", "codex"];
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
