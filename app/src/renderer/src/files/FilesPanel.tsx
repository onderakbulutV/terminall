import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { FileEntry, FileRef } from "@shared/files";
import { folderName } from "@shared/workspaces";
import { ChevronIcon, FileIcon, FolderIcon, RefreshIcon } from "../components/icons";
import { Select } from "../components/Select";
import { useSharedGitRepos } from "../git/sharedRepos";
import { repoAt } from "../sidebar/checkoutInfo";
import { PanelAction, PanelHeader } from "../sidebar/PanelHeader";
import { useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { activeTab, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { terminals } from "../terminal/sessions";
import { fileName, fileTabId } from "./fileKinds";
import { changesUnder, rootFor, rootsOf, type ChangeTone, type Root } from "./treeLogic";
import { IndentGuide } from "../components/IndentGuide";

type Listed = { entries: FileEntry[]; more: number } | { error: string };

const useTree = create<{ chosen: Root | null; open: Record<string, string[]>; lists: Record<string, Listed> }>()(() => ({
  chosen: null, open: {}, lists: {},
}));

const keyOf = (r: Root) => `${r.workspace}:${r.root}`;

async function list(r: Root, path: string): Promise<void> {
  const reply = await window.terminall.queries.query("filesList", { ...r, path });
  const listed: Listed = !reply.ok ? { error: reply.error } : reply.result.ok ? reply.result : { error: reply.result.error };
  useTree.setState((s) => ({ lists: { ...s.lists, [`${keyOf(r)}/${path}`]: listed } }));
}

function toggle(r: Root, path: string): void {
  const key = keyOf(r);
  const open = useTree.getState().open[key] ?? [];
  const next = open.includes(path) ? open.filter((p) => p !== path) : [...open, path];
  useTree.setState((s) => ({ open: { ...s.open, [key]: next } }));
  if (!open.includes(path)) void list(r, path);
}

const TONE: Record<Exclude<ChangeTone, null>, string> = { changed: "text-warn", new: "text-ok2" };

export function FilesPanel() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const chosen = useTree((s) => s.chosen);
  const shown = useTabs((s) => activeTab(s));
  const rows = useDashboard((s) => s.state?.sessions);
  const chats = useChats((s) => s.chats);
  const repos = useSharedGitRepos(30_000);
  const roots = useMemo(() => rootsOf(workspaces), [workspaces]);

  const shownCwd = shown?.kind === "file" ? shown.file?.root
    : shown?.kind === "terminal" ? rows?.find((r) => r.live && r.terminal === shown.id)?.cwd || terminals.get(shown.id)?.cwd
    : shown?.kind === "chat" && shown.chat ? chats[shown.chat]?.cwd : undefined;
  const current = chosen && roots.some((r) => keyOf(r) === keyOf(chosen)) ? chosen : rootFor(shownCwd, workspaces);

  useEffect(() => {
    if (current) void list(current, "");
  }, [current?.workspace, current?.root]);

  const label = (r: Root) => {
    const w = workspaces.find((x) => x.id === r.workspace);
    const t = w?.worktrees?.find((x) => x.path === r.root);
    return `${w?.name ?? ""} · ${t ? t.branch : repoAt(r.root, repos)?.branch ?? folderName(r.root)}`;
  };
  const refresh = () => {
    if (!current) return;
    void list(current, "");
    for (const path of useTree.getState().open[keyOf(current)] ?? []) void list(current, path);
  };

  return (
    <>
      <PanelHeader title="Files">
        {current && <PanelAction label="Read the folders again" onClick={refresh}><RefreshIcon className="size-[18px]" /></PanelAction>}
      </PanelHeader>
      {!current ? (
        <p className="px-4 py-2 text-body text-muted">Add a workspace to see its files here.</p>
      ) : (
        <>
          <div className="px-3 pb-2">
            <Select aria-label="Folder" className="w-full" value={keyOf(current)}
              onChange={(e) => useTree.setState({ chosen: roots.find((r) => keyOf(r) === e.target.value) ?? null })}>
              {roots.map((r) => <option key={keyOf(r)} value={keyOf(r)}>{label(r)}</option>)}
            </Select>
          </div>
          <div role="tree" aria-label="Files" className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
            <Folder root={current} path="" depth={0} changes={changesUnder(current.root, repoAt(current.root, repos))} />
          </div>
        </>
      )}
    </>
  );
}

/** A row's indent for each level, and where a folder's line runs: the centre of its arrow. */
const STEP = 14;
const GUIDE = 4 + 8;

function Folder({ root, path, depth, changes }: { root: Root; path: string; depth: number; changes: Map<string, ChangeTone> }) {
  const listed = useTree((s) => s.lists[`${keyOf(root)}/${path}`]);
  const open = useTree((s) => s.open[keyOf(root)]);
  const activeId = useTabs((s) => s.activeId);
  if (!listed) return <p className="py-1 text-body text-muted" style={{ paddingLeft: 12 + depth * 14 }}>Reading…</p>;
  if ("error" in listed) return <p className="py-1 text-body text-muted" style={{ paddingLeft: 12 + depth * 14 }}>{listed.error}</p>;
  return (
    <>
      {listed.entries.map((e) => {
        const rel = path ? `${path}/${e.name}` : e.name;
        const expanded = e.dir && (open ?? []).includes(rel);
        const ref: FileRef = { ...root, path: rel };
        const id = fileTabId(ref);
        const tone = changes.get(rel);
        return (
          <div key={rel} role="treeitem" aria-expanded={e.dir ? expanded : undefined}>
            <button type="button" title={rel}
              onClick={() => (e.dir ? toggle(root, rel) : useTabs.getState().openFile(id, ref, fileName(rel)))}
              className={`flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md pr-2 text-left text-title ${
                activeId === id ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`}
              style={{ paddingLeft: 4 + depth * 14 }}>
              <span className="grid size-4 shrink-0 place-items-center text-muted">{e.dir && <ChevronIcon open={expanded} className="size-3" />}</span>
              {e.dir ? <FolderIcon className="size-4 shrink-0 text-muted" /> : <FileIcon className="size-4 shrink-0 text-muted" />}
              <span className={`min-w-0 truncate ${tone ? TONE[tone] : ""}`}>{e.name}</span>
            </button>
            {/* the folder's rows, with a line down from its arrow */}
            {expanded && <IndentGuide x={GUIDE + depth * STEP}><Folder root={root} path={rel} depth={depth + 1} changes={changes} /></IndentGuide>}
          </div>
        );
      })}
      {listed.more > 0 && <p className="py-1 text-body text-faint" style={{ paddingLeft: 26 + depth * 14 }}>{listed.more} more aren't shown</p>}
    </>
  );
}
