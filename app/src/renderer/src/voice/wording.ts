// What voice input says: a microphone's label and tip, the screen reader's phases, where the words went, and
// the "kept" offer when their field is gone. DOM-free, so it is tested in node.
import type { VoiceSnapshot } from "./controller";
import { isProblem, isRunning } from "./phases";
import type { VoiceField, VoiceTarget } from "./target";

export interface MicView {
  pressed: boolean;
  /** The phase while this field is being dictated into, else "ready". */
  state: string;
  label: string;
  title: string;
}

/** A field's microphone: pressed while that field is being dictated into; its tip says how to stop. */
export function micView(s: VoiceSnapshot<VoiceTarget>, field: VoiceField, language: string): MicView {
  const running = isRunning(s.phase);
  const mine = running && s.target?.node === field;
  const push = s.mode === "push";
  const title = s.phase === "transcribing" ? "Finishing the last words · Esc: cancel"
    : running ? `Listening in ${language} · ${push && s.held ? "let go of ⌃⇧V" : "click or ⌃⇧V"} to stop · Esc: cancel`
    : `Dictate in ${language} (${push ? "or hold ⌃⇧V" : "or ⌃⇧V"}) · the language is in Settings › Voice`;
  return { pressed: mine, state: mine ? s.phase : "ready", label: running ? "Stop dictating" : `Dictate in ${language}`, title };
}

/** What the screen reader hears for a snapshot: a phase, never every word heard. null: keep what it last said. */
export function announcement(s: Pick<VoiceSnapshot<unknown>, "phase" | "message">, language: string): string | null {
  if (s.phase === "starting") return `Starting to listen in ${language}`;
  if (s.phase === "listening") return `Listening in ${language}`;
  if (s.phase === "transcribing") return "Finishing";
  if (isProblem(s.phase)) return s.message;
  return s.message || null;
}

/** The note once the words are in a field the user can't see now ("" when it is in sight). */
export function insertedNotice(target: VoiceTarget, inSight: boolean): string {
  if (inSight) return "";
  return target.kind === "message" ? "The dictated words are in Write to session." : `The dictated words are in ${target.name}.`;
}

/** What the screen reader hears once the words are in. */
export const insertedAnnouncement = (target: VoiceTarget): string =>
  `Dictated text put in ${target.kind === "field" ? target.name : "the field"}`;

export interface OfferView {
  title: string;
  about: string;
  /** The button that puts the words back in their field; null when there is none to go to. */
  insert: string | null;
}

/** The words, kept when their field is gone or now writes to another session. `listed`: the row they were
 *  dictated for is still in the sessions table. */
export function offerView(target: VoiceTarget, listed: boolean): OfferView {
  const title = "Dictated text kept";
  if (target.kind === "field") {
    return { title, about: `You dictated this into ${target.name}, which has closed. Select the words to copy them.`, insert: null };
  }
  if (listed) {
    return { title, about: `You dictated this for ${target.name}, but another row is selected now, so nothing was put in the field.`,
      insert: `Insert into the draft for ${target.name}` };
  }
  const whom = target.key === null ? "no row" : target.name;
  return { title, about: `You dictated this for ${whom}, which isn't listed now, so nothing was put in a field. Select the words to copy them.`,
    insert: null };
}

/** Whether the row a message-field target was pinned with is still listed. */
export const stillListed = (target: VoiceTarget, rows: readonly { sid: string }[]): boolean =>
  target.kind === "message" && target.key !== null && rows.some((r) => r.sid === target.key);
