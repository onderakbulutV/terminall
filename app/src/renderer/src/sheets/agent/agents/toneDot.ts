import type { Tone } from "../agentState";

/** An agent's dot colour by its tone. */
export const TONE_DOT: Record<Tone, string> = { attention: "bg-warn", active: "bg-accent", ok: "bg-ok", error: "bg-err", idle: "bg-faint" };
