// The dashboard's one-letter keys for the views (the Python window's): l timeline, d git changes, q answer,
// y replies, c compare, t which edited files, f which feed, n needs attention. DOM-free: the hook says whether the
// key was typed into a field.
import {
  openAnswer, openChanges, openCompare, openReplies, openTimeline, toggleAttention, toggleFeed, toggleFiles,
} from "../sheets/openViews";

export const VIEW_KEYS: Record<string, () => void> = {
  l: () => openTimeline(),
  d: () => openChanges(),
  q: () => void openAnswer(),
  y: () => openReplies(),
  c: () => openCompare(),
  t: () => toggleFiles(),
  f: () => toggleFeed(),
  n: () => toggleAttention(),
};

export interface KeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  isComposing?: boolean;
}

/** What else is going on: typing in a field or a terminal, or the palette or a view open. */
export interface KeyContext {
  typing: boolean;
  busy: boolean;
}

/** The view a key opens on the dashboard, or null when the key is someone else's. */
export function viewKey(e: KeyLike, ctx: KeyContext): (() => void) | null {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || ctx.typing || ctx.busy) return null;
  return Object.hasOwn(VIEW_KEYS, e.key) ? VIEW_KEYS[e.key] : null;
}
