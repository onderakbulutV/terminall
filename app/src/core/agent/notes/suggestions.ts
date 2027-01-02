// The notes Ally suggests when an agent is done. They stay with the agent and reach the project's file only when you
// keep them: what a project's own files or a worker's report say must not become a standing instruction by itself.
import { NOTE_SECTIONS, type NoteSection } from "@shared/projectNotes";
import { arr, isObject, type Json } from "../../json";
import type { Mission } from "../missions";
import { fold } from "../text";
import { hasNote, noteLine, repositoryOf, type ProjectNotes } from "./projectNotes";

/** The most one answer may suggest, and the most an agent keeps. */
export const MAX_NOTES = 3;
const KEPT = 30;

export const NOTE_SCHEMA = {
  type: "object",
  properties: { project: { type: "string" }, section: { type: "string", enum: Object.keys(NOTE_SECTIONS) }, note: { type: "string" } },
  required: ["project", "section", "note"], additionalProperties: false,
};

/** A note as an agent keeps it: open until you keep or dismiss it, and remembered after that, so it isn't suggested again. */
export interface KeptSuggestion {
  id: string;
  root: string;
  section: NoteSection;
  text: string;
  settled: boolean;
}

export interface ProposedNote {
  project: string;
  section: NoteSection;
  note: string;
}

const isSection = (v: unknown): v is NoteSection => typeof v === "string" && Object.hasOwn(NOTE_SECTIONS, v);

/** The notes of a decision, checked like any untrusted text: only about the agent's own projects. */
export function readNotes(value: unknown, projects: readonly string[]): ProposedNote[] {
  return arr(value).flatMap((n) => {
    if (!isObject(n) || !isSection(n.section)) return [];
    const project = projects.find((p) => fold(p) === fold(String(n.project ?? "").trim())) ?? (projects.length === 1 ? projects[0] : "");
    const note = noteLine(n.note);
    return project && note ? [{ project, section: n.section, note }] : [];
  }).slice(0, MAX_NOTES);
}

/** Puts a finished agent's notes up for you, leaving out what the project's notes say already and what you settled before. */
export function suggest(m: Mission, proposed: readonly ProposedNote[], notes: ProjectNotes, home: string): void {
  for (const p of proposed) {
    const folder = m.rootOf(p.project);
    const text = noteLine(p.note, home);
    if (!folder || !text || m.suggested.some((s) => fold(s.text) === fold(text))) continue;
    const root = repositoryOf(folder);              // now: a worktree may be gone by the time you keep it
    try {
      if (hasNote(notes.read(root).text, text)) continue;
    } catch {
      // unreadable notes: suggested all the same
    }
    const last = m.suggested.at(-1);
    m.suggested.push({ id: `note-${last ? Number(last.id.slice(5)) + 1 : 1}`, root, section: p.section, text, settled: false });
  }
  m.suggested = m.suggested.slice(-KEPT);
}

export const openNotes = (m: Mission): KeptSuggestion[] => m.suggested.filter((s) => !s.settled);

export const suggestedJson = (list: readonly KeptSuggestion[]): Json[] => list.map((s) => ({ ...s }));

export const readSuggested = (value: unknown): KeptSuggestion[] => arr(value).flatMap((s) => isObject(s) && typeof s.id === "string" && /^note-\d+$/.test(s.id)
  && typeof s.root === "string" && isSection(s.section) && typeof s.text === "string"
  ? [{ id: s.id, root: s.root, section: s.section, text: s.text, settled: s.settled === true }] : []).slice(-KEPT);
