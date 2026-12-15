import { create } from "zustand";
import { folderName, type Workspace, type WorktreeRecord } from "@shared/workspaces";
import { warn } from "../feedback/feedback";

interface WorkspacesStore {
  workspaces: Workspace[];
  loaded: boolean;
  receive(reply: { workspaces: Workspace[]; problem: string }): void;
  /** Asks for a folder and adds a workspace named after it. */
  add(): Promise<void>;
  /** Adds a workspace for `folder`, named after it. */
  addPath(folder: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  /** Asks for a folder and adds it to the workspace. */
  addFolder(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  addWorktree(id: string, record: WorktreeRecord): Promise<void>;
  dropWorktree(id: string, path: string): Promise<void>;
}

const api = () => window.terminall.workspaces;
let shown = "";

/** The saved workspaces; every change is saved through the main process, which sends the list back. */
export const useWorkspaces = create<WorkspacesStore>()((set, get) => {
  const save = async (next: Workspace[]) => get().receive(await api().save(next));
  return {
    workspaces: [],
    loaded: false,
    receive: ({ workspaces, problem }) => {
      set({ workspaces, loaded: true });
      if (problem && problem !== shown) warn(problem);
      shown = problem;
    },
    add: async () => {
      const folder = await window.terminall.terminals.chooseFolder();
      if (folder) await get().addPath(folder);
    },
    addPath: (folder) => save([...get().workspaces, { id: crypto.randomUUID(), name: folderName(folder), folders: [folder] }]),
    rename: (id, name) => save(get().workspaces.map((w) => (w.id === id && name.trim() ? { ...w, name: name.trim() } : w))),
    addFolder: async (id) => {
      const folder = await window.terminall.terminals.chooseFolder();
      if (!folder) return;
      await save(get().workspaces.map((w) => (w.id === id ? { ...w, folders: [...new Set([...w.folders, folder])] } : w)));
    },
    remove: (id) => save(get().workspaces.filter((w) => w.id !== id)),
    addWorktree: (id, record) => save(get().workspaces.map((w) => (w.id === id
      ? { ...w, worktrees: [...(w.worktrees ?? []).filter((t) => t.path !== record.path), record] } : w))),
    dropWorktree: (id, path) => save(get().workspaces.map((w) => (w.id === id
      ? { ...w, worktrees: (w.worktrees ?? []).filter((t) => t.path !== path) } : w))),
  };
});

/** Loads the list once, and takes every later change. */
export function watchWorkspaces(): void {
  void api().load().then((reply) => useWorkspaces.getState().receive(reply));
  api().onChange((reply) => useWorkspaces.getState().receive(reply));
}
