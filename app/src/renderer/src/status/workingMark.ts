import type { SessionStatus } from "@shared/dashboard";

// The session's tab icon already turns while it works, so a header leaves "working" out while that tab is open.
export const statusBesideName = (status: SessionStatus, tabOpen: boolean): boolean => status !== "working" || !tabOpen;

export const hasTerminalTab = (terminal: string | null | undefined, tabIds: readonly string[]): boolean =>
  !!terminal && tabIds.includes(terminal);
