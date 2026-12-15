// The workspaces file (workspaces.json beside the window's settings), read and written by the main process.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { BrowserWindow, ipcMain } from "electron";
import { WorkspaceChannel, type Workspace, type WorktreeRecord } from "@shared/workspaces";
import { problemText } from "@shared/problems";

const VERSION = 1;
const MAX = 50;

/** The workspaces as the app keeps them, whatever the file or the window sent: each with an id, a name and absolute
 *  folders; duplicates and empty ones dropped. */
export function cleanWorkspaces(raw: unknown): Workspace[] {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: Workspace[] = [];
  for (const item of list.slice(0, MAX)) {
    if (typeof item !== "object" || item === null) continue;
    const w = item as Record<string, unknown>;
    const id = typeof w.id === "string" && /^[\w-]{1,64}$/.test(w.id) ? w.id : "";
    const name = typeof w.name === "string" ? w.name.trim().slice(0, 80) : "";
    const folders = [...new Set((Array.isArray(w.folders) ? w.folders : [])
      .filter((f): f is string => typeof f === "string" && isAbsolute(f))
      .map((f) => f.replace(/(.)\/+$/, "$1")))];
    if (!id || !name || !folders.length || seen.has(id)) continue;
    seen.add(id);
    const worktrees = cleanWorktrees(w.worktrees);
    out.push(worktrees.length ? { id, name, folders, worktrees } : { id, name, folders });
  }
  return out;
}

const MAX_WORKTREES = 100;
const trimPath = (f: string) => f.replace(/(.)\/+$/, "$1");

function cleanWorktrees(raw: unknown): WorktreeRecord[] {
  const seen = new Set<string>();
  const out: WorktreeRecord[] = [];
  for (const item of (Array.isArray(raw) ? raw : []).slice(0, MAX_WORKTREES)) {
    if (typeof item !== "object" || item === null) continue;
    const t = item as Record<string, unknown>;
    const path = typeof t.path === "string" && isAbsolute(t.path) ? trimPath(t.path) : "";
    const source = typeof t.source === "string" && isAbsolute(t.source) ? trimPath(t.source) : "";
    const branch = typeof t.branch === "string" && /^[^\x00-\x1f\x7f]{1,200}$/.test(t.branch) ? t.branch : "";
    if (!path || !source || !branch || path === source || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, branch, source });
  }
  return out;
}

export class WorkspaceStore {
  constructor(private readonly path: string | null) {}

  load(): { workspaces: Workspace[]; problem: string } {
    if (!this.path || !existsSync(this.path)) return { workspaces: [], problem: "" };
    try {
      const data = JSON.parse(readFileSync(this.path, "utf8")) as { workspaces?: unknown };
      return { workspaces: cleanWorkspaces(data.workspaces), problem: "" };
    } catch {
      return { workspaces: [], problem: "The workspaces file couldn't be read, so no workspaces are shown. Adding one starts a new file." };
    }
  }

  /** Writes the whole list in one step (a half-written file never replaces the old one). */
  save(raw: unknown): { workspaces: Workspace[]; problem: string } {
    const workspaces = cleanWorkspaces(raw);
    if (!this.path) return { workspaces, problem: "" };
    try {
      mkdirSync(dirname(this.path), { recursive: true });       // the app's config folder may not exist yet
      const temp = `${this.path}.tmp`;
      writeFileSync(temp, JSON.stringify({ version: VERSION, workspaces }, null, 2) + "\n", { mode: 0o600 });
      renameSync(temp, this.path);
      return { workspaces, problem: "" };
    } catch (error) {
      return { workspaces, problem: `The workspaces couldn't be saved: ${problemText(error)}` };
    }
  }
}

/** Lets the window load and save the workspaces, only from the app's own page. */
export function registerWorkspaceIpc(store: WorkspaceStore, isOwnPage: (url: string) => boolean,
  changed: (workspaces: Workspace[]) => void = () => {}): void {
  changed(store.load().workspaces);
  const refused = { workspaces: [], problem: "Workspaces are only for terminALL's own window." };
  ipcMain.handle(WorkspaceChannel.load, (event) => (isOwnPage(event.senderFrame?.url ?? "") ? store.load() : refused));
  ipcMain.handle(WorkspaceChannel.save, (event, list: unknown) => {
    if (!isOwnPage(event.senderFrame?.url ?? "")) return refused;
    const reply = store.save(list);
    changed(reply.workspaces);
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(WorkspaceChannel.load, reply);
    return reply;
  });
}
