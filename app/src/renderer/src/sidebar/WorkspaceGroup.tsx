import { useState } from "react";
import type { GitRepoRow } from "@shared/git";
import { folderName, type Workspace } from "@shared/workspaces";
import { BranchIcon, ChevronIcon, DotsIcon, FolderIcon, PlusIcon, RobotIcon } from "../components/icons";
import { useLayout } from "../store/layout";
import { useWorkspaces } from "../store/workspaces";
import type { Checkout, SidebarGroup } from "./groups";
import { changeCount, repoAt } from "./checkoutInfo";
import { removeWorkspace, removeWorktree } from "./worktreeActions";
import { openNewWorktree } from "../sheets/openWorkViews";
import { useGitSelection } from "../git/selection";
import { useTabs } from "../store/tabs";
import { Menu, MenuItem, MenuSection } from "../components/Menu";
import { NewItems } from "./NewItems";
import { SidebarRow } from "./SidebarRow";
import { createAgentIn } from "./workspaceActions";
import { IndentGuide } from "../components/IndentGuide";

/** Where the lines run: down from the centre of a workspace's arrow, and of a checkout's (indented past it). */
const WORKSPACE_GUIDE = 6 + 7;
const CHECKOUT_GUIDE = 18 + 10;

/** A workspace with the sessions in its folders. Its + starts a chat, a terminal or an agent in its folder, or a new
 *  worktree; its "More" menu renames it, adds a folder or removes it. The last group, Other, lists what belongs to no
 *  workspace; each of its sessions can make a workspace of its folder. */
export function WorkspaceGroup({ group, activeTab, repos }: { group: SidebarGroup; activeTab: string | null; repos: GitRepoRow[] }) {
  const w = group.workspace;
  const id = w?.id ?? "";
  const folded = useLayout((s) => s.collapsed.includes(id));
  const collapsed = useLayout((s) => s.collapsed);
  const collapsedSet = new Set(collapsed);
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
            <HeaderButton label={`New in ${w.name}`} pressed={menu === "new"} hidden onClick={() => setMenu(menu === "new" ? "" : "new")}>
              <PlusIcon className="size-4" />
            </HeaderButton>
            <HeaderButton label="More" pressed={menu === "more"} hidden onClick={() => setMenu(menu === "more" ? "" : "more")}>
              <DotsIcon className="size-4" />
            </HeaderButton>
            {menu === "new" && (
              <Menu onClose={close}>
                <NewItems w={w} folder={w.folders[0]} name={w.name} />
                <MenuSection title="Agent" about="Works on a goal in steps.">
                  <MenuItem icon={<RobotIcon />} onClick={() => createAgentIn(w.folders[0])}>New agent</MenuItem>
                </MenuSection>
                {repoAt(w.folders[0], repos) && (
                  <MenuItem icon={<BranchIcon />} onClick={() => openNewWorktree(w.id, w.folders[0])}>New worktree…</MenuItem>
                )}
              </Menu>
            )}
            {menu === "more" && (
              <Menu onClose={close}>
                <MenuItem onClick={() => { close(); setRenaming(true); }}>Rename</MenuItem>
                <MenuItem onClick={() => { close(); void useWorkspaces.getState().addFolder(w.id); }}>Add a folder…</MenuItem>
                <MenuItem danger onClick={() => { close(); void removeWorkspace(w); }}>Remove workspace</MenuItem>
              </Menu>
            )}
          </>
        )}
      </div>
      {/* what is inside the workspace, and inside each checkout, with a line down from its arrow */}
      {!folded && (
        <IndentGuide x={WORKSPACE_GUIDE} className="mt-0.5 flex flex-col gap-px">
          {w ? group.checkouts.map((c) => (
            <div key={c.path} className="flex flex-col gap-px">
              <CheckoutRow w={w} checkout={c} repo={repoAt(c.path, repos)} />
              {!collapsedSet.has(`checkout:${c.path}`) && c.items.length > 0 && (
                <IndentGuide x={CHECKOUT_GUIDE} className="flex flex-col gap-px">
                  {c.items.map((item) => <SidebarRow key={item.key} item={item} active={activeTab === item.tabId} nested />)}
                </IndentGuide>
              )}
            </div>
          )) : group.items.map((item) => <SidebarRow key={item.key} item={item} active={activeTab === item.tabId} canAddFolder />)}
        </IndentGuide>
      )}
    </section>
  );
}

function CheckoutRow({ w, checkout: c, repo }: { w: Workspace; checkout: Checkout; repo: GitRepoRow | null }) {
  const [menu, setMenu] = useState<"" | "new" | "more">("");
  const close = () => setMenu("");
  const name = repo?.branch ?? c.worktree?.branch ?? folderName(c.path);
  const changes = changeCount(repo);
  const foldKey = `checkout:${c.path}`;
  const folded = useLayout((s) => s.collapsed.includes(foldKey));
  const toggle = useLayout((s) => s.toggleGroup);
  const review = () => {
    if (!repo) return;
    useGitSelection.getState().choose(repo.id);
    useTabs.getState().openGitPanel();
  };
  return (
    <div className="group relative flex items-center gap-0.5 rounded-md pr-1 hover:bg-row-hover">
      <button type="button" title={c.worktree ? `Worktree · ${c.path}` : `Main checkout · ${c.path}`} aria-expanded={c.items.length ? !folded : undefined}
        onClick={() => (c.items.length ? toggle(foldKey) : setMenu("new"))}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pl-[18px] text-left">
        <span className="grid size-5 shrink-0 place-items-center text-muted">{c.items.length > 0 && <ChevronIcon open={!folded} className="size-3.5" />}</span>
        {/* a checkout in git, the main one or a worktree, shows its branch; a folder outside git, the folder */}
        {c.worktree || repo ? <BranchIcon className="size-4 shrink-0 text-muted" /> : <FolderIcon className="size-4 shrink-0 text-muted" />}
        <span className="min-w-0 flex-1 truncate text-title text-bright">{name}</span>
        {changes && (
          <span className={`shrink-0 pr-1 text-body ${menu ? "invisible" : "group-hover:invisible"}`}>
            <span className="text-ok2">+{changes.adds}</span> <span className="text-err">−{changes.dels}</span>
          </span>
        )}
      </button>
      <span className={`absolute top-1/2 right-1 -translate-y-1/2 rounded-md bg-bar ${menu ? "" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"}`}>
        <span className="flex rounded-md bg-row-hover">
        <HeaderButton label={`New in ${name}`} pressed={menu === "new"} onClick={() => setMenu(menu === "new" ? "" : "new")}>
          <PlusIcon className="size-4" />
        </HeaderButton>
        <HeaderButton label={`More for ${name}`} pressed={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")}>
          <DotsIcon className="size-4" />
        </HeaderButton>
        </span>
      </span>
      {menu === "new" && (
        <Menu onClose={close}>
          <NewItems w={w} folder={c.path} name={name} />
          {!c.worktree && repo && <MenuItem icon={<BranchIcon />} onClick={() => openNewWorktree(w.id, c.path)}>New worktree from here…</MenuItem>}
        </Menu>
      )}
      {menu === "more" && (
        <Menu onClose={close}>
          <MenuItem disabled={!repo} onClick={review}>Review changes</MenuItem>
          {c.worktree && <MenuItem danger onClick={() => void removeWorktree(w, c.worktree!)}>Remove worktree…</MenuItem>}
        </Menu>
      )}
    </div>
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
