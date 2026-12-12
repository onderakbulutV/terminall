// Every view that opens over the dashboard, by kind. A view adds itself here with one line, and opens with
// useSheet.getState().open(kind, args).
import type { ComponentType } from "react";
import { RepliesSheet } from "./RepliesSheet";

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
};
