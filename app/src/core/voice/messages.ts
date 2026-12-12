// What voice input tells the user, for the problems found on this side of the helper. The helper words the
// ones it finds itself (permissions, the language, the microphone).

export const WRONG_LOCALE = "Voice input works in English (en-US) and Turkish (tr-TR) only.";
export const UNKNOWN = "This recording has ended or was replaced. Start a new one.";
export const CLOSED = "Voice input is off because the window is closing.";
export const NOTHING_HEARD = "Nothing was heard.";
export const REPLACED = "Replaced by a new recording.";
export const HELPER_MISSING = "Voice input isn't installed with this copy of terminALL. Install terminALL again, then try again.";
export const HELPER_STOPPED = "the speech recognizer quit unexpectedly. Try again.";

export const stoppedAfter = (seconds: number): string => `Stopped listening after ${seconds} seconds.`;
export const couldntStart = (why: string): string => `Voice input couldn't start: ${why}`;
export const stoppedBecause = (why: string): string => `Voice input stopped: ${why}`;
