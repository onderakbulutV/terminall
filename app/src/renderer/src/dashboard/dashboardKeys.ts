// The dashboard's single-letter keys (s Library, p presets, g General Agent Chat), as in the Python window: they work only while the dashboard is shown with no
// view, list or text field taking the keys. DOM-free, so it is tested in node.

export type DashboardKey = "library" | "presets" | "agent" | "command" | "cancel";

export const KEYS: Record<string, DashboardKey> = { s: "library", p: "presets", g: "agent", "/": "command", Escape: "cancel" };

export interface KeyContext {
  /** The dashboard is shown, with no view over it and the palette closed. */
  free: boolean;
  /** The key went to a text field or a terminal. */
  typing: boolean;
  /** ⌘, Ctrl or ⌥ was held. */
  modified: boolean;
}

/** What a key does on the dashboard (null: nothing, it belongs to someone else). */
export function dashboardKey(key: string, ctx: KeyContext): DashboardKey | null {
  if (!ctx.free || ctx.typing || ctx.modified) return null;
  return KEYS[key] ?? null;
}

/** Whether a key event's target takes typing: a text field, a list box, editable text or a terminal. */
export function isTypingTarget(target: { closest?(selector: string): unknown } | null): boolean {
  return Boolean(target?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true'], .xterm"));
}
