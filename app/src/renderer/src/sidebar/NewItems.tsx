import { isChatAgent } from "@shared/agents";
import type { Workspace } from "@shared/workspaces";
import { AgentStart } from "../agents/AgentStart";
import { useChatAgents, useInstalledAgents } from "../agents/installed";
import { RobotIcon, TerminalIcon } from "../components/icons";
import { MenuItem } from "../components/Menu";
import { startChat } from "../store/chats";
import { createAgentIn } from "./workspaceActions";
import { openIn } from "./worktreeActions";

/** What a + menu starts in `folder`: a chat, an agent's own command line in a terminal, a plain terminal, or an agent
 *  that works on a goal. However many coding agents there are, it stays these four lines. `name`: what the tabs are
 *  named after (the workspace or the branch). */
export function NewItems({ w, folder, name }: { w: Workspace; folder: string; name: string }) {
  const installed = useInstalledAgents();
  const chats = useChatAgents();
  return (
    <>
      <AgentStart what="chat" label="New chat" workspace={w.id} offered={chats}
        start={(a) => { if (isChatAgent(a)) void startChat(a, folder, w.id); }} />
      {installed.length > 0 && (
        <AgentStart what="terminal" label="New terminal" workspace={w.id} offered={installed} start={(a) => openIn(w.id, folder, a, name)} />
      )}
      <MenuItem icon={<TerminalIcon />} onClick={() => openIn(w.id, folder, "terminal", name)}>Empty terminal</MenuItem>
      <MenuItem icon={<RobotIcon />} onClick={() => createAgentIn(folder)}>New agent…</MenuItem>
    </>
  );
}
