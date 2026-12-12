// The dashboard's tunable numbers. The user's settings override them; nothing changes them at run time.

export interface CoreSettings {
  /** Working, but nothing written to the transcript for this long: it may be stuck. */
  stuckMinutes: number;
  /** Tokens; 0 guesses the context window from the model and Claude Code's settings. */
  contextWindow: number;
  /** Transcripts of closed sessions and file edits are read back this far. */
  historyHours: number;
  /** Length of a plan's usage window, in seconds. */
  usageWindow: number;
  /** The live feed's history, in seconds. */
  feedWindow: number;
  sessionColors: readonly string[];
}

export const DEFAULT_SETTINGS: CoreSettings = {
  stuckMinutes: 10,
  contextWindow: 0,
  historyHours: 24,
  usageWindow: 5 * 3600,
  feedWindow: 3 * 3600,
  sessionColors: ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"],
};
