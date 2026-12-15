import { create } from "zustand";
import type { NoteSide, ReviewNote } from "./reviewNotes";

interface ReviewNotesStore {
  notes: ReviewNote[];
  open: { repo: string; path: string; side: NoteSide; line: number; editing: string | null } | null;
  sendTo: Record<string, string>;
  start(repo: string, path: string, side: NoteSide, line: number, editing?: string | null): void;
  cancel(): void;
  save(note: Omit<ReviewNote, "id">, editing: string | null): void;
  remove(id: string): void;
  clear(repo: string): void;
  choose(repo: string, key: string): void;
}

let next = 0;

export const useReviewNotes = create<ReviewNotesStore>()((set) => ({
  notes: [],
  open: null,
  sendTo: {},
  start: (repo, path, side, line, editing = null) => set({ open: { repo, path, side, line, editing } }),
  cancel: () => set({ open: null }),
  save: (note, editing) => set((s) => ({
    open: null,
    notes: editing
      ? s.notes.map((n) => (n.id === editing ? { ...n, text: note.text } : n))
      : [...s.notes, { ...note, id: `note-${++next}` }],
  })),
  remove: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
  clear: (repo) => set((s) => ({ notes: s.notes.filter((n) => n.repo !== repo), open: s.open?.repo === repo ? null : s.open })),
  choose: (repo, key) => set((s) => ({ sendTo: { ...s.sendTo, [repo]: key } })),
}));
