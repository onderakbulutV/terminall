export interface FileRef {
  workspace: string;
  root: string;
  path: string;
}

export interface FileEntry {
  name: string;
  dir: boolean;
}

export type FileList = { ok: true; entries: FileEntry[]; more: number } | { ok: false; error: string };

export type FileContent =
  | { kind: "text"; text: string; version: string; eol: "\n" | "\r\n"; size: number }
  | { kind: "image"; dataUrl: string; size: number }
  | { kind: "pdf"; data: string; size: number }
  | { kind: "other"; size: number; why: string }
  | { kind: "error"; error: string };

export type FileSaved = { ok: true; version: string } | { ok: false; conflict: boolean; error: string };

export const IMAGE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
  ico: "image/x-icon", svg: "image/svg+xml",
};

export const extensionOf = (path: string): string => {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

export const FilesChannel = { unsaved: "files:unsaved" } as const;

export interface FilesApi {
  setUnsaved(count: number): void;
}
