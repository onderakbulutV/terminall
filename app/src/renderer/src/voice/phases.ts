// The page's voice input phases, and the words it uses when the main process gives none.

/** "ready" (nothing running), "starting" (permissions, the language and the microphone are being checked),
 *  "listening", "transcribing" (the last words are being finished), and the problems that stay until the next try. */
export type VoicePhase = "ready" | "starting" | "listening" | "transcribing" | VoiceProblem;
export type VoiceProblem = "error" | "denied" | "unavailable";

export const PROBLEMS: readonly string[] = ["error", "denied", "unavailable"];
export const RUNNING: readonly string[] = ["starting", "listening", "transcribing"];

export const isProblem = (phase: string | undefined): phase is VoiceProblem => PROBLEMS.includes(phase ?? "");
export const isRunning = (phase: string | undefined): boolean => RUNNING.includes(phase ?? "");

export const START_FAILED = "Voice input couldn't start. Try again.";
export const NOTHING_HEARD = "Nothing was heard.";
