// Each project's notes: a Markdown file in terminALL's own folder, outside every project, so it never ends up in a
// commit and a repository's worktrees share it. Only you write it, by hand or by keeping what Ally suggests.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { NOTE_SECTIONS, NOTES_READ, type NoteSection, type NotesSaved, type NotesText } from "@shared/projectNotes";
import { problemText } from "@shared/problems";
import { readText, writeFileAtomic } from "../../config/files";
import { masked } from "../delivery/textGate";
import { cpLen, cpSlice, fold, printable, squeeze } from "../text";

/** Its name, in the folder of terminALL's settings. */
export const NOTES_FOLDER = "project-notes";
export const MAX_NOTE = 300;
const MAX_FILE = 200_000;

/** Where `path` leads, or itself when it isn't there. */
export const realPath = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const hash = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The repository a project folder belongs to: a worktree's is the one it was made from. */
export function repositoryOf(root: string): string {
  const dotGit = join(root, ".git");
  try {
    if (!statSync(dotGit).isFile()) return realPath(root);
    const at = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1] ?? "";
    const m = /^(\/.+)\/\.git\/worktrees\/[^/]+$/.exec(at);
    return m && existsSync(m[1]) ? realPath(m[1]) : realPath(root);
  } catch {
    return realPath(root);
  }
}

/** A note as it goes into the file: one line, without what makes a heading or a list, or looks like a secret ("" for none). */
export const noteLine = (text: unknown, home = ""): string => typeof text !== "string" ? ""
  : cpSlice(masked(squeeze(printable(text.replace(/\s+/g, " "))), home).replace(/^(?:[-*+#>]+\s+)+/, ""), 0, MAX_NOTE).trim();

/** Whether the notes already say `note`. */
export const hasNote = (text: string, note: string): boolean => {
  const plain = (s: string) => fold(squeeze(s)).replace(/^[-*+]\s+/, "").replace(/\.$/, "");
  return text.split("\n").some((l) => plain(l) === plain(note));
};

/** The notes with `note` added at the end of its section, which is made when it isn't there. */
export function withNote(text: string, section: NoteSection, note: string): string {
  const title = `## ${NOTE_SECTIONS[section]}`;
  const lines = text.trimEnd() ? text.trimEnd().split("\n") : ["# Project notes"];
  const at = lines.findIndex((l) => fold(l.trim()) === fold(title));
  if (at < 0) return [...lines, "", title, `- ${note}`, ""].join("\n");
  let end = lines.findIndex((l, i) => i > at && /^#{1,2}\s/.test(l));
  if (end < 0) end = lines.length;
  while (end > at + 1 && !lines[end - 1].trim()) end -= 1;
  lines.splice(end, 0, `- ${note}`);
  return lines.join("\n") + "\n";
}

export class ProjectNotes {
  private readonly here = new Map<string, string>();

  /** Without a folder they are kept for this run only. */
  constructor(private readonly folder = "", private readonly home = "") {}

  path(root: string): string {
    const repository = repositoryOf(root);
    return join(this.folder, hash(repository).slice(0, 12), `${basename(repository).replace(/[^\w.-]+/g, "-") || "project"}.md`);
  }

  private text(root: string): string {
    const path = this.path(root);
    const text = this.folder ? readText(path) : this.here.get(path) ?? "";
    if (text instanceof Error) throw text;
    return (text ?? "").replace(/\r\n/g, "\n");
  }

  read(root: string): NotesText {
    const text = this.text(root);
    return { text, version: hash(text) };
  }

  /** Whether a project has notes, without reading them. */
  has(root: string): boolean {
    const path = this.path(root);
    if (!this.folder) return Boolean(this.here.get(path)?.trim());
    try {
      return statSync(path).size > 1;
    } catch {
      return false;
    }
  }

  save(root: string, text: string, version: string, force = false): NotesSaved {
    if (text.length > MAX_FILE) return { ok: false, conflict: false, error: "These notes are too long to save." };
    try {
      if (!force && this.read(root).version !== version) return { ok: false, conflict: true, error: "The notes changed since you opened them." };
      const path = this.path(root);
      if (this.folder) writeFileAtomic(path, text);
      else this.here.set(path, text);
      return { ok: true, version: hash(text) };
    } catch (e) {
      return { ok: false, conflict: false, error: `The notes couldn't be saved: ${problemText(e)}` };
    }
  }

  /** Adds one note; "" or why it couldn't. */
  add(root: string, section: NoteSection, note: string): string {
    const clean = noteLine(note, this.home);
    if (!clean) return "Write the note first.";
    try {
      const { text, version } = this.read(root);
      if (hasNote(text, clean)) return "";
      const saved = this.save(root, withNote(text, section, clean), version);
      return saved.ok ? "" : saved.error;
    } catch (e) {
      return `The notes couldn't be read: ${problemText(e)}`;
    }
  }

  /** What Ally is given for an agent's projects, by their names: at most NOTES_READ characters together. */
  forAlly(projects: readonly { name: string; root: string }[]): Record<string, string> {
    const out: Record<string, string> = {};
    let left = NOTES_READ;
    for (const p of projects) {
      let text = "";
      try {
        text = masked(this.text(p.root).trim(), this.home);
      } catch {
        // notes that can't be read don't stop the work
      }
      if (!text || left <= 0) continue;
      out[p.name] = cpLen(text) > left ? `${cpSlice(text, 0, left)}\n(the rest is left out)` : text;
      left -= cpLen(text);
    }
    return out;
  }
}

/** Where the notes are, beside the agents' own files ("" keeps them for this run only). */
export const notesFolder = (inboxPath: string | null | undefined): string => (inboxPath ? join(dirname(inboxPath), NOTES_FOLDER) : "");
