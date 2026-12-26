import type { Workspace } from "@shared/workspaces";
import { TerminalIcon } from "../components/icons";
import { MenuItem, MenuSection } from "../components/Menu";
import { ClaudeMark, CodexMark } from "../components/ProviderMark";
import { startChat } from "../store/chats";
import { openIn } from "./worktreeActions";

/** What a + menu starts in `folder`, in its two kinds: a chat drawn by terminALL, or an agent's own command line in a
 *  terminal tab. `name`: what the tabs are named after (the workspace or the branch). */
export function NewItems({ w, folder, name }: { w: Workspace; folder: string; name: string }) {
  return (
    <>
      <MenuSection title="Chat" about="You allow each change.">
        <MenuItem icon={<ClaudeMark />} onClick={() => void startChat("claude", folder, w.id)}>New Claude chat</MenuItem>
        <MenuItem icon={<CodexMark />} onClick={() => void startChat("codex", folder, w.id)}>New Codex chat</MenuItem>
      </MenuSection>
      <MenuSection title="Terminal" about="A command line, in a tab.">
        <MenuItem icon={<ClaudeMark />} onClick={() => openIn(w.id, folder, "claude", name)}>Claude Code in a terminal</MenuItem>
        <MenuItem icon={<CodexMark />} onClick={() => openIn(w.id, folder, "codex", name)}>Codex in a terminal</MenuItem>
        <MenuItem icon={<TerminalIcon />} onClick={() => openIn(w.id, folder, "terminal", name)}>Empty terminal</MenuItem>
      </MenuSection>
    </>
  );
}
