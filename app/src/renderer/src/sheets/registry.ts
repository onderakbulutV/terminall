// Every view that opens over the dashboard, by kind. A view adds itself here with one line, and opens with
// useSheet.getState().open(kind, args).
import type { ComponentType } from "react";
import { AgentSheet } from "./agent/AgentSheet";
import { AnswerSheet } from "./answer/AnswerSheet";
import { ChangesSheet } from "./changes/ChangesSheet";
import { CompareSheet } from "./compare/CompareSheet";
import { LibrarySheet } from "./library/LibrarySheet";
import { PresetsSheet } from "./presets/PresetsSheet";
import { RepliesSheet } from "./RepliesSheet";
import { TimelineSheet } from "./timeline/TimelineSheet";
import { WorktreeSheet } from "./worktree/WorktreeSheet";
import { SettingsSheet } from "../settings/SettingsSheet";

export interface SheetProps {
  args: Record<string, unknown>;
  close(): void;
}

export interface SheetDefinition {
  title: string;
  component: ComponentType<SheetProps>;
}

export const SHEETS: Record<string, SheetDefinition> = {
  replies: { title: "Replies", component: RepliesSheet },
  timeline: { title: "Timeline", component: TimelineSheet },
  changes: { title: "Git changes", component: ChangesSheet },
  compare: { title: "Compare", component: CompareSheet },
  answer: { title: "Answer", component: AnswerSheet },
  settings: { title: "Settings", component: SettingsSheet },
  library: { title: "Library", component: LibrarySheet },
  presets: { title: "Project presets", component: PresetsSheet },
  worktree: { title: "Create worktree and open session", component: WorktreeSheet },
  agent: { title: "General Agent Chat", component: AgentSheet },
};
