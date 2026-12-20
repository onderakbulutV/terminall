// A run that couldn't start, and system errors said the way Python says them (e.strerror).
import { getSystemErrorMessage } from "node:util";
import type { ModelProvider } from "@shared/agentModels";
import { problemText } from "@shared/problems";

/** A run that couldn't start: the message says why, for the user. `signIn`: because this agent's sign-in is needed. */
export class RunError extends Error {
  override name = "RunError";
  constructor(message: string, readonly signIn?: ModelProvider) {
    super(message);
  }
}

/** A system error's own words ("Permission denied"), as Python's e.strerror; else the error's message. */
export function systemMessage(error: unknown): string {
  const errno = (error as { errno?: unknown } | null)?.errno;
  if (typeof errno === "number" && errno < 0) {
    const words = getSystemErrorMessage(errno);
    if (words) return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return problemText(error);
}
