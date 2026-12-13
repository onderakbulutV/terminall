// Which field a recording writes into, and whether its words may still go there. DOM-free, so it is tested in node.

/** A text field voice input can dictate into: the dashboard's message field, or a field of its own (such as an
 *  agent's message field), which names itself and whom it writes to. `E` is the text box (a DOM element). */
export interface VoiceField<E = unknown> {
  /** A field of its own: its name (for the "kept" offer) and whom it writes to. None: the message field, which
   *  writes to the selected row. */
  own?(): { name: string; key: string | null };
  /** The text box while it is shown, else null. */
  element(): E | null;
  /** Puts `text` at the cursor (at the end while the box isn't shown), as if typed. Never sends. */
  insert(text: string): void;
  /** A field of its own whose owner is gone (the agent removed, the chat closed): its words are offered back. */
  gone?(): boolean;
}

/** What a recording was pinned to when it started: the field, whom it wrote to then, and its name. */
export interface VoiceTarget<E = unknown> {
  kind: "message" | "field";
  key: string | null;
  node: VoiceField<E>;
  name: string;
}

/** The message field, and the row it writes to now. */
export interface MessageNow<E = unknown> {
  selected: string | null;
  selectedName: string;
  message: VoiceField<E>;
}

/** Which field a recording starting now writes into: `focused` (the field whose microphone was clicked, or the
 *  one with the cursor for ⌃⇧V) when it is a field of its own, else the message field for the selected row. */
export function pinTarget<E>(focused: VoiceField<E> | null | undefined, now: MessageNow<E>): VoiceTarget<E> {
  const own = focused?.own?.();
  if (focused && own) return { kind: "field", key: own.key ?? null, node: focused, name: own.name };
  return { kind: "message", key: now.selected ?? null, node: now.message, name: now.selectedName || "the selected row" };
}

/** "insert" while `target` still writes to the same place, "offer" otherwise. The message field is shared by
 *  every row, so it takes the words only while the row it was pinned with is selected. A field of its own only
 *  ever writes to its owner, so it takes them (also while not shown) until it says it is gone. */
export function placement<E>(target: VoiceTarget<E> | null | undefined, now: { selected: string | null }): "insert" | "offer" {
  if (!target) return "offer";
  if (target.kind === "field") return target.node.gone?.() ? "offer" : "insert";
  return (now.selected ?? null) === target.key ? "insert" : "offer";
}
