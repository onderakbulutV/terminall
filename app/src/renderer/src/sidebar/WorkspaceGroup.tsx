import { useState } from "react";
import { ChatIcon, ChevronIcon, DotsIcon, PlusIcon } from "../components/icons";
import { ClaudeMark, CodexMark } from "../components/ProviderMark";
import { useLayout } from "../store/layout";
import { useWorkspaces } from "../store/workspaces";
import type { SidebarGroup } from "./groups";
import { Menu, MenuItem } from "../components/Menu";
import { SidebarRow } from "./SidebarRow";
import { createAgentIn, openChatIn, openSessionIn } from "./workspaceActions";

/** A workspace with the sessions in its folders. Its + starts a Claude Code or Codex session in its folder, or a new
 *  agent; its "More" menu renames it, adds a folder or removes it. The last group, Other, lists what belongs to no
 *  workspace; each of its sessions can make a workspace of its folder. */
export function WorkspaceGroup({ group, activeTab }: { group: SidebarGroup; activeTab: string | null }) {
  const w = group.workspace;
  const id = w?.id ?? "";
  const folded = useLayout((s) => s.collapsed.includes(id));
  const toggle = useLayout((s) => s.toggleGroup);
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<"" | "new" | "more">("");
  const close = () => setMenu("");
  const rename = (name: string) => {
    if (w) void useWorkspaces.getState().rename(w.id, name);
    setRenaming(false);
  };

  return (
    <section className="mb-1">
      <div className="group relative flex items-center gap-0.5 rounded-md pr-1 hover:bg-row-hover">
        <button type="button" onClick={() => toggle(id)} aria-expanded={!folded}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1.5 pl-1.5 text-left text-title font-semibold text-bright">
          <ChevronIcon open={!folded} className="size-3.5 text-muted" />
          {renaming && w ? (
            <input autoFocus defaultValue={w.name} aria-label="Workspace name" onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter") rename(e.currentTarget.value);
                if (e.key === "Escape") setRenaming(false);
              }}
              onBlur={(e) => rename(e.currentTarget.value)}
              className="min-w-0 flex-1 rounded border border-accent bg-bg px-1 text-title font-normal text-bright outline-none" />
          ) : (
            <span className="truncate" title={w ? w.folders.join("\n") : "Open sessions and terminals that belong to no workspace"}>
              {w?.name ?? "Other"}
            </span>
          )}
        </button>
        {w && (
          <>
            <HeaderButton label={`New session in ${w.name}`} pressed={menu === "new"} hidden onClick={() => setMenu(menu === "new" ? "" : "new")}>
              <PlusIcon className="size-4" />
            </HeaderButton>
            <HeaderButton label="More" pressed={menu === "more"} hidden onClick={() => setMenu(menu === "more" ? "" : "more")}>
              <DotsIcon className="size-4" />
            </HeaderButton>
            {menu === "new" && (
              <Menu onClose={close}>
                <MenuItem icon={<ClaudeMark />} onClick={() => { close(); openChatIn(w, "claude"); }}>New Claude chat</MenuItem>
                <MenuItem icon={<CodexMark />} onClick={() => { close(); openChatIn(w, "codex"); }}>New Codex chat</MenuItem>
                <MenuItem icon={<ClaudeMark />} onClick={() => { close(); openSessionIn(w, "claude"); }}>Open new Claude session</MenuItem>
                <MenuItem icon={<CodexMark />} onClick={() => { close(); openSessionIn(w, "codex"); }}>Open new Codex session</MenuItem>
                <MenuItem icon={<ChatIcon />} onClick={() => { close(); createAgentIn(w); }}>Create agent</MenuItem>
              </Menu>
            )}
            {menu === "more" && (
              <Menu onClose={close}>
                <MenuItem onClick={() => { close(); setRenaming(true); }}>Rename</MenuItem>
                <MenuItem onClick={() => { close(); void useWorkspaces.getState().addFolder(w.id); }}>Add a folder…</MenuItem>
                <MenuItem danger onClick={() => { close(); void useWorkspaces.getState().remove(w.id); }}>Remove workspace</MenuItem>
              </Menu>
            )}
          </>
        )}
      </div>
      {!folded && (
        <div className="mt-0.5 flex flex-col gap-px">
          {group.items.map((item) => <SidebarRow key={item.key} item={item} active={activeTab === item.tabId} canAddFolder={!w} />)}
          {!group.items.length && w && (
            <p className="py-1 pl-7 text-body text-muted">No sessions yet.</p>
          )}
        </div>
      )}
    </section>
  );
}

/** A small button on the workspace's line; `hidden` ones show only while the line is hovered (or the menu is open). */
function HeaderButton({ label, pressed, hidden, onClick, children }:
  { label: string; pressed: boolean; hidden?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={pressed} onClick={onClick}
      className={`grid size-7 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-bar hover:text-bright ${
        hidden && !pressed ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100" : ""} ${pressed ? "bg-bar text-bright" : ""}`}>
      {children}
    </button>
  );
}
