// Workspaces: named sets of folders the user works in. A session belongs to the workspace whose folder holds its
// working folder, and shows under it in the sidebar.

export interface Workspace {
  id: string;
  name: string;
  /** Absolute folders; a session in any of them (or below) belongs here. */
  folders: string[];
  worktrees?: WorktreeRecord[];
}

export interface WorktreeRecord {
  path: string;
  branch: string;
  source: string;
}

export const placesOf = (w: Workspace): string[] => [...w.folders, ...(w.worktrees ?? []).map((t) => t.path)];

export const WorkspaceChannel = {
  load: "workspaces:load",
  save: "workspaces:save",
} as const;

export interface WorkspacesApi {
  load(): Promise<{ workspaces: Workspace[]; problem: string }>;
  /** Saves the whole list; the reply is what was kept (anything invalid is dropped). */
  save(workspaces: Workspace[]): Promise<{ workspaces: Workspace[]; problem: string }>;
  /** The list after any save (another window's too). */
  onChange(listener: (reply: { workspaces: Workspace[]; problem: string }) => void): () => void;
}

/** Whether `path` is `folder` or inside it. */
export function isInside(path: string, folder: string): boolean {
  const root = folder.replace(/\/+$/, "");
  return path === root || path.startsWith(root + "/");
}

/** The workspace `path` belongs to: the one with the deepest folder holding it (a nested folder wins). */
export function workspaceOf(path: string, workspaces: Workspace[]): Workspace | null {
  let best: Workspace | null = null;
  let depth = -1;
  for (const w of workspaces) {
    for (const folder of placesOf(w)) {
      if (path && isInside(path, folder) && folder.length > depth) {
        best = w;
        depth = folder.length;
      }
    }
  }
  return best;
}

/** The last part of a folder's path, as a workspace's default name. */
export const folderName = (path: string): string => path.replace(/\/+$/, "").split("/").pop() || path;

export function checkoutOf(path: string, w: Workspace): string | null {
  let best: string | null = null;
  for (const place of placesOf(w)) if (path && isInside(path, place) && place.length > (best?.length ?? -1)) best = place;
  return best;
}
