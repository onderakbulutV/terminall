// The JSON lines spoken with the Swift voice helper (app/native/voice/main.swift).
// Commands, one per line on its stdin:
//   {"command":"start","id":"…","locale":"en-US"}   {"command":"stop","id":"…"}   {"command":"cancel","id":"…"}
// Events, one per line on its stdout:
//   {"id":"…","event":"listening"}   {"id":"…","event":"level","level":0.42}
//   {"id":"…","event":"partial","text":"…"}   {"id":"…","event":"final","text":"…"}
//   {"id":"…","event":"error","message":"…"}   {"id":"…","event":"refused","state":"denied","message":"…"}
import { num, obj, parseLine, str } from "../json";
import type { RefusedState, VoiceEvent } from "./engine";
import type { VoiceLocale } from "./options";

export type HelperCommand =
  | { command: "start"; id: string; locale: VoiceLocale }
  | { command: "stop" | "cancel"; id: string };

const REFUSED: readonly string[] = ["denied", "unavailable", "error"] satisfies RefusedState[];
const START_FAILED = "Voice input couldn't start.";

/** One command as the helper reads it. */
export const commandLine = (command: HelperCommand): string => JSON.stringify(command) + "\n";

/** One line the helper wrote, or undefined when it isn't an event about a recording. */
export function readEvent(line: string): VoiceEvent | undefined {
  const record = obj(parseLine(line));
  const id = str(record.id);
  if (!id) return undefined;
  switch (str(record.event)) {
    case "listening":
      return { id, kind: "listening" };
    case "level":
      return { id, kind: "level", level: num(record.level) };
    case "partial":
      return { id, kind: "partial", text: str(record.text) };
    case "final":
      return { id, kind: "final", text: str(record.text) };
    case "error":
      return { id, kind: "error", message: str(record.message) };
    case "refused": {
      const state = str(record.state);
      return { id, kind: "refused", state: REFUSED.includes(state) ? (state as RefusedState) : "error",
        message: str(record.message) || START_FAILED };
    }
    default:
      return undefined;
  }
}
