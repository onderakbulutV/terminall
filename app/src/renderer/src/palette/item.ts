import type { ChatAgent } from "@shared/chat";

export const SEARCH_LABEL = "Search files, chats, sessions and actions";

/** The kinds of things the palette finds, in the order they are listed when they match equally well. */
export const GROUPS = ["Actions", "Sessions", "Chats", "Terminals", "Files", "Settings"] as const;
export type PaletteGroup = (typeof GROUPS)[number];

/** What the palette lists before anything is typed. */
export const SECTIONS = ["Waiting for you", "Start", "Go to", "Open now"] as const;
export type PaletteSection = (typeof SECTIONS)[number];

export type PaletteIconName = ChatAgent | "agent" | "branch" | "file" | "files" | "chat" | "library" | "overview" | "settings" | "terminal" | "view";

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  icon: PaletteIconName;
  label: string;
  sub: string;
  /** More words it is found by. */
  words?: string;
  shortcut?: string;
  /** Where it is listed before anything is typed; without one it only shows once it matches. */
  section?: PaletteSection;
  run(): void;
}
