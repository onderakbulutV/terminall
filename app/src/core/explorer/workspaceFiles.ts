import { chmodSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { extensionOf, IMAGE_TYPES, type FileContent, type FileEntry, type FileList, type FileRef, type FileSaved } from "@shared/files";
import { placesOf, type Workspace } from "@shared/workspaces";
import { problemText } from "@shared/problems";
import { canonical } from "../worktrees/paths";

export const MAX_ENTRIES = 2000;
export const MAX_TEXT = 2 * 1024 * 1024;
export const MAX_IMAGE = 10 * 1024 * 1024;
export const MAX_PDF = 25 * 1024 * 1024;

type Resolved = { ok: true; abs: string } | { ok: false; error: string };

// Paths are resolved through symlinks first, so a link can't lead outside the workspace's folder.
export function resolveIn(workspaces: Workspace[], ref: FileRef): Resolved {
  const w = workspaces.find((x) => x.id === ref.workspace);
  if (!w || !placesOf(w).includes(ref.root)) return { ok: false, error: "That folder isn't in the workspace any more." };
  const rel = String(ref.path ?? "");
  if (isAbsolute(rel) || rel.split("/").includes("..")) return { ok: false, error: "That path isn't inside the workspace." };
  const root = canonical(ref.root);
  const abs = canonical(join(root, rel));
  if (abs !== root && !abs.startsWith(`${root}/`)) return { ok: false, error: "That path leads outside the workspace." };
  return { ok: true, abs };
}

const versionOf = (abs: string): string => {
  const s = statSync(abs);
  return `${s.mtimeMs}:${s.size}`;
};

export function listFolder(workspaces: Workspace[], ref: FileRef): FileList {
  const at = resolveIn(workspaces, ref);
  if (!at.ok) return at;
  try {
    const entries: FileEntry[] = [];
    for (const d of readdirSync(at.abs, { withFileTypes: true })) {
      if (d.name === ".git") continue;
      let dir = d.isDirectory();
      if (d.isSymbolicLink()) {
        try {
          dir = statSync(join(at.abs, d.name)).isDirectory();
        } catch {
          dir = false;
        }
      }
      entries.push({ name: d.name, dir });
    }
    entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.dir ? -1 : 1));
    return { ok: true, entries: entries.slice(0, MAX_ENTRIES), more: Math.max(0, entries.length - MAX_ENTRIES) };
  } catch (e) {
    return { ok: false, error: `The folder couldn't be read: ${problemText(e)}` };
  }
}

export function readFile(workspaces: Workspace[], ref: FileRef): FileContent {
  const at = resolveIn(workspaces, ref);
  if (!at.ok) return { kind: "error", error: at.error };
  try {
    const stat = statSync(at.abs);
    if (!stat.isFile()) return { kind: "error", error: "That isn't a file." };
    const image = IMAGE_TYPES[extensionOf(at.abs)];
    if (image) {
      if (stat.size > MAX_IMAGE) return { kind: "other", size: stat.size, why: "This image is too large to show here." };
      return { kind: "image", size: stat.size, dataUrl: `data:${image};base64,${readFileSync(at.abs).toString("base64")}` };
    }
    if (extensionOf(at.abs) === "pdf") {
      if (stat.size > MAX_PDF) return { kind: "other", size: stat.size, why: "This PDF is too large to show here." };
      return { kind: "pdf", size: stat.size, data: readFileSync(at.abs).toString("base64") };
    }
    if (stat.size > MAX_TEXT) return { kind: "other", size: stat.size, why: "This file is too large to open here." };
    const bytes = readFileSync(at.abs);
    if (bytes.subarray(0, 8000).includes(0)) return { kind: "other", size: stat.size, why: "This file isn't text." };
    let raw: string;
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { kind: "other", size: stat.size, why: "This file isn't UTF-8 text, so it isn't opened for editing." };
    }
    const crlf = (raw.match(/\r\n/g) ?? []).length;
    const eol = crlf > 0 && crlf * 2 >= (raw.match(/\n/g) ?? []).length ? "\r\n" : "\n";
    return { kind: "text", text: raw.replace(/\r\n/g, "\n"), eol, size: stat.size, version: `${stat.mtimeMs}:${stat.size}` };
  } catch (e) {
    return { kind: "error", error: `The file couldn't be read: ${problemText(e)}` };
  }
}

export function saveFile(workspaces: Workspace[], ref: FileRef, text: string, eol: "\n" | "\r\n", version: string, force: boolean): FileSaved {
  const at = resolveIn(workspaces, ref);
  if (!at.ok) return { ok: false, conflict: false, error: at.error };
  if (typeof text !== "string" || text.length > MAX_TEXT) return { ok: false, conflict: false, error: "This text is too large to save here." };
  let mode: number;
  try {
    const stat = statSync(at.abs);
    if (!stat.isFile()) return { ok: false, conflict: false, error: "That isn't a file." };
    if (!force && `${stat.mtimeMs}:${stat.size}` !== version) {
      return { ok: false, conflict: true, error: "The file changed on disk since it was opened." };
    }
    mode = stat.mode & 0o7777;
  } catch {
    return { ok: false, conflict: false, error: "The file is gone. It may have been moved or deleted." };
  }
  const temp = join(dirname(at.abs), `.${basename(at.abs)}.terminall-${process.pid}-${Date.now()}.tmp`);
  try {
    writeFileSync(temp, eol === "\r\n" ? text.replace(/\n/g, "\r\n") : text, { flag: "wx", mode });
    chmodSync(temp, mode);
    renameSync(temp, at.abs);
    return { ok: true, version: versionOf(at.abs) };
  } catch (e) {
    try {
      unlinkSync(temp);
    } catch {
      // already gone
    }
    return { ok: false, conflict: false, error: `The file couldn't be saved: ${problemText(e)}` };
  }
}
