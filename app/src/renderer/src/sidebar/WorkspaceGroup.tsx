import { useState } from "react";
import { ChevronIcon, TerminalIcon } from "../components/icons";
import { ClaudeMark, CodexMark } from "../components/ProviderMark";
import { launchIn, type SessionKind } from "../terminal/launch";
import { terminals } from "../terminal/sessions";
import { useLayout } from "../store/layout";
import { useWorkspaces } from "../store/workspaces";
import type { SidebarGroup } from "./groups";
import { SidebarRow } from "./SidebarRow";

const KIND_NAME: Record<SessionKind, string> = { terminal: "Terminal", claude: "Claude Code", codex: "Codex" };

/** A workspace with its sessions and terminals: fold it, start a terminal, Claude Code or Codex in it, rename it,
 *  add a folder, remove it. "Other" (no workspace) only lists. */
export function WorkspaceGroup({ group, isActive }: { group: SidebarGroup; isActive(key: string): boolean }) {
  const id = group.workspace?.id ?? "";
  const folded = useLayout((s) => s.collapsed.includes(id));
  const toggle = useLayout((s) => s.toggleGroup);
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState(false);
  const w = group.workspace;

  const start = (kind: SessionKind) => {
    if (!w) return;
    terminals.open({ launch: launchIn(w.folders[0], kind), name: `${KIND_NAME[kind]} · ${w.name}` });
  };

  return (
    <section className="mb-1">
      <div className="group flex items-center gap-1 rounded-md pr-1 hover:bg-row-hover">
        <button type="button" onClick={() => toggle(id)} aria-expanded={!folded}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 pl-1.5 text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
          <ChevronIcon open={!folded} />
          {renaming && w ? (
            <input autoFocus defaultValue={w.name} aria-label="Workspace name"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter") { void useWorkspaces.getState().rename(w.id, e.currentTarget.value); setRenaming(false); }
                if (e.key === "Escape") setRenaming(false);
              }}
              onBlur={(e) => { void useWorkspaces.getState().rename(w.id, e.currentTarget.value); setRenaming(false); }}
              className="min-w-0 flex-1 rounded border border-accent bg-bg px-1 text-[12px] font-normal tracking-normal text-bright normal-case outline-none" />
          ) : (
            <span className="truncate" title={w ? w.folders.join("\n") : "Sessions outside every workspace"}>{w?.name ?? "Other"}</span>
          )}
          <span className="ml-1 font-normal text-faint">{group.items.length || ""}</span>
        </button>
        {w && (
          <div className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <IconButton label={`New terminal in ${w.name}`} onClick={() => start("terminal")}><TerminalIcon /></IconButton>
            <IconButton label={`Start Claude Code in ${w.name}`} onClick={() => start("claude")}><ClaudeMark /></IconButton>
            <IconButton label={`Start Codex in ${w.name}`} onClick={() => start("codex")}><CodexMark /></IconButton>
            <div className="relative">
              <IconButton label="More" onClick={() => setMenu((m) => !m)}><span className="text-xs leading-none">⋯</span></IconButton>
              {menu && (
                <div role="menu" onMouseLeave={() => setMenu(false)}
                  className="absolute top-6 right-0 z-20 w-40 rounded-md border border-border-focus bg-panel py-1 text-xs shadow-xl">
                  <MenuItem onClick={() => { setMenu(false); setRenaming(true); }}>Rename</MenuItem>
                  <MenuItem onClick={() => { setMenu(false); void useWorkspaces.getState().addFolder(w.id); }}>Add a folder…</MenuItem>
                  <MenuItem onClick={() => { setMenu(false); void useWorkspaces.getState().remove(w.id); }} danger>Remove workspace</MenuItem>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {!folded && (
        <div className="mt-0.5 flex flex-col gap-px">
          {group.items.map((item) => <SidebarRow key={item.key} item={item} active={isActive(item.key)} />)}
          {!group.items.length && w && <p className="py-1 pl-6 text-[12px] text-faint">Nothing open here yet.</p>}
        </div>
      )}
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid size-6 cursor-pointer place-items-center rounded text-muted hover:bg-bar hover:text-bright">
      {children}
    </button>
  );
}

function MenuItem({ onClick, danger, children }: { onClick(): void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={`block w-full cursor-pointer px-3 py-1.5 text-left hover:bg-row-hover ${danger ? "text-err" : "text-text"}`}>
      {children}
    </button>
  );
}
