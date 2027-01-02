// Every view, by kind: it opens as a tab in the middle of the window (useSheet.getState().open(kind, args)). A view
// adds itself here with one line, and its title in titles.ts.
import type { ComponentType } from "react";
import { AgentsSheet } from "./agent/AgentSheet";
import { AnswerSheet } from "./answer/AnswerSheet";
import { ChangesSheet } from "./changes/ChangesSheet";
import { CompareSheet } from "./compare/CompareSheet";
import { LibrarySheet } from "./library/LibrarySheet";
import { PresetsSheet } from "./presets/PresetsSheet";
import { RepliesSheet } from "./RepliesSheet";
import { TimelineSheet } from "./timeline/TimelineSheet";
import { WorktreeSheet } from "./worktree/WorktreeSheet";
import { NewWorktreeSheet } from "./worktree/NewWorktreeSheet";
import { NotesSheet } from "../notes/NotesSheet";
import { WelcomeView } from "../welcome/WelcomeView";
import { SHEET_TITLES } from "./titles";

export interface SheetProps {
  args: Record<string, unknown>;
  close(): void;
}

export interface SheetDefinition {
  title: string;
  component: ComponentType<SheetProps>;
}

export const SHEETS: Record<string, SheetDefinition> = {
  replies: { title: SHEET_TITLES.replies, component: RepliesSheet },
  timeline: { title: SHEET_TITLES.timeline, component: TimelineSheet },
  changes: { title: SHEET_TITLES.changes, component: ChangesSheet },
  compare: { title: SHEET_TITLES.compare, component: CompareSheet },
  answer: { title: SHEET_TITLES.answer, component: AnswerSheet },
  library: { title: SHEET_TITLES.library, component: LibrarySheet },
  presets: { title: SHEET_TITLES.presets, component: PresetsSheet },
  worktree: { title: SHEET_TITLES.worktree, component: WorktreeSheet },
  newWorktree: { title: SHEET_TITLES.newWorktree, component: NewWorktreeSheet },
  agents: { title: SHEET_TITLES.agents, component: AgentsSheet },
  notes: { title: SHEET_TITLES.notes, component: NotesSheet },
  welcome: { title: SHEET_TITLES.welcome, component: WelcomeView },
};
