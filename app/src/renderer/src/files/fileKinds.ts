import { extensionOf, type FileRef } from "@shared/files";

export type LanguageKey = "javascript" | "jsx" | "typescript" | "tsx" | "python" | "json" | "markdown" | "css" | "html" | "yaml"
  | "rust" | "go" | "sql" | "xml";

const BY_EXTENSION: Record<string, LanguageKey> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx", ts: "typescript", mts: "typescript", cts: "typescript",
  tsx: "tsx", py: "python", pyi: "python", json: "json", jsonc: "json", md: "markdown", markdown: "markdown", css: "css",
  scss: "css", html: "html", htm: "html", vue: "html", yml: "yaml", yaml: "yaml", rs: "rust", go: "go", sql: "sql", xml: "xml",
  svg: "xml", plist: "xml",
};

export const languageOf = (path: string): LanguageKey | null => BY_EXTENSION[extensionOf(path)] ?? null;

export type PreviewKind = "markdown" | "csv" | null;

export const previewOf = (path: string): PreviewKind => {
  const ext = extensionOf(path);
  return ext === "md" || ext === "markdown" ? "markdown" : ext === "csv" || ext === "tsv" ? "csv" : null;
};

export const fileTabId = (ref: FileRef): string => `file:${ref.workspace}:${ref.root}:${ref.path}`;

export const fileName = (path: string): string => path.split("/").pop() || path;

export const folderTrail = (root: string, path: string): string =>
  [root.replace(/\/+$/, "").split("/").pop() ?? root, ...path.split("/").slice(0, -1)].filter(Boolean).join(" › ");
