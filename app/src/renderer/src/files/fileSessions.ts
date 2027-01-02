import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { create } from "zustand";
import type { FileContent, FileRef, FileSaved } from "@shared/files";
import { askToConfirm } from "../dialogs/confirm";
import { fail } from "../feedback/feedback";
import { editorExtensions, loadLanguage } from "./editorSetup";
import { languageOf } from "./fileKinds";

type Text = Extract<FileContent, { kind: "text" }>;

/** Where an editor's text comes from and goes to: a workspace's file, or a project's notes. */
export interface TextSource {
  /** Its path or name: the language it is coloured in, and its preview. */
  path: string;
  read(): Promise<Text | null>;
  save(text: string, eol: "\n" | "\r\n", version: string, force: boolean): Promise<FileSaved>;
  /** Shown while it is empty. */
  hint?: string;
}

export const workspaceFile = (ref: FileRef): TextSource => ({
  path: ref.path,
  read: async () => {
    const reply = await window.terminall.queries.query("fileRead", ref);
    return reply.ok && reply.result.kind === "text" ? reply.result : null;
  },
  save: async (text, eol, version, force) => {
    const reply = await window.terminall.queries.query("fileSave", { ...ref, text, eol, version, force });
    return reply.ok ? reply.result : { ok: false, conflict: false, error: reply.error };
  },
});

interface FileState {
  dirty: boolean;
  stale: boolean;
  saving: boolean;
  preview: boolean;
}

const BLANK: FileState = { dirty: false, stale: false, saving: false, preview: false };

export const useFileStates = create<{ files: Record<string, FileState>; patch(id: string, p: Partial<FileState>): void; drop(id: string): void }>()((set) => ({
  files: {},
  patch: (id, p) => set((s) => ({ files: { ...s.files, [id]: { ...(s.files[id] ?? BLANK), ...p } } })),
  drop: (id) => set((s) => {
    const { [id]: _, ...files } = s.files;
    return { files };
  }),
}));

const patch = (id: string, p: Partial<FileState>) => useFileStates.getState().patch(id, p);

// The editor lives outside React, so switching tabs keeps unsaved text and its undo history.
export class FileSession {
  readonly view: EditorView;
  private saved: string;
  private version: string;
  private eol: "\n" | "\r\n";
  private readonly language = new Compartment();

  constructor(readonly id: string, readonly source: TextSource, content: Text) {
    this.saved = content.text;
    this.version = content.version;
    this.eol = content.eol;
    this.view = new EditorView({ state: EditorState.create({ doc: content.text,
      extensions: editorExtensions(() => void this.save(false), this.language.of([]), () => patch(id, { dirty: this.dirty }), source.hint) }) });
    const key = languageOf(source.path);
    if (key) void loadLanguage(key).then((support) => this.view.dispatch({ effects: this.language.reconfigure(support) })).catch(() => {});
    patch(id, { dirty: false, stale: false });
  }

  get dirty(): boolean {
    return this.view.state.doc.toString() !== this.saved;
  }

  get text(): string {
    return this.view.state.doc.toString();
  }

  mount(parent: HTMLElement): void {
    if (this.view.dom.parentElement !== parent) parent.append(this.view.dom);
    this.view.requestMeasure();
  }

  /** `ask`: a file that changed meanwhile is asked about; otherwise the bar above the editor says so. */
  async save(force: boolean, ask = true): Promise<void> {
    if (!force && !this.dirty) return;
    const text = this.text;
    patch(this.id, { saving: true });
    const saved = await this.source.save(text, this.eol, this.version, force);
    patch(this.id, { saving: false });
    if (saved.ok) {
      this.saved = text;
      this.version = saved.version;
      patch(this.id, { dirty: this.dirty, stale: false });
      return;
    }
    if (saved.conflict && ask && await askToConfirm({ title: "The file changed on disk",
      body: "Something else changed it since you opened it, an agent perhaps. Overwrite it with your version?", confirm: "Overwrite", danger: true })) {
      return this.save(true);
    }
    if (saved.conflict) return patch(this.id, { stale: true });
    fail(saved.error, "Couldn't save the file");
  }

  async refresh(): Promise<void> {
    const now = await this.source.read();
    if (!now || now.version === this.version) return;
    if (this.dirty) return patch(this.id, { stale: true });
    this.replace(now);
  }

  async reload(): Promise<void> {
    const now = await this.source.read();
    if (now) this.replace(now);
  }

  private replace(content: Text): void {
    this.saved = content.text;
    this.version = content.version;
    this.eol = content.eol;
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: content.text } });
    patch(this.id, { dirty: false, stale: false });
  }

  dispose(): void {
    this.view.destroy();
    useFileStates.getState().drop(this.id);
  }
}

const sessions = new Map<string, FileSession>();

export const fileSessions = {
  get: (id: string) => sessions.get(id),
  open: (id: string, source: TextSource, content: Text): FileSession => {
    const found = sessions.get(id);
    if (found) return found;
    const made = new FileSession(id, source, content);
    sessions.set(id, made);
    return made;
  },
  close: (id: string) => {
    sessions.get(id)?.dispose();
    sessions.delete(id);
  },
  anyDirty: () => [...sessions.values()].some((s) => s.dirty),
};

export function watchUnsaved(): void {
  let told = 0;
  useFileStates.subscribe((s) => {
    const count = Object.values(s.files).filter((f) => f.dirty).length;
    if (count !== told) window.terminall.files.setUnsaved((told = count));
  });
}
