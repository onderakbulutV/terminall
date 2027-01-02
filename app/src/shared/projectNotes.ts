// The notes you and Ally keep about a project: one Markdown file each, in terminALL's own folder.

/** Where a note goes in the file, and its heading there. */
export const NOTE_SECTIONS = { commands: "Commands", conventions: "Conventions", pitfalls: "Pitfalls" } as const;
export type NoteSection = keyof typeof NOTE_SECTIONS;

/** The characters of an agent's notes that Ally reads, all its projects together. */
export const NOTES_READ = 6000;

/** A note Ally suggests: in the file only once you keep it. */
export interface NoteSuggestion {
  id: string;
  agent: string;               // the agent whose work it comes from
  agentName: string;
  section: NoteSection;
  text: string;
}

/** A project in the Notes list. */
export interface ProjectNotesRow {
  root: string;
  name: string;
  label: string;
  /** It has notes. */
  kept: boolean;
  suggestions: NoteSuggestion[];
}

export interface NotesText {
  text: string;
  /** What the file held, for telling whether it changed since. */
  version: string;
}

export type NotesSaved = { ok: true; version: string } | { ok: false; conflict: boolean; error: string };
