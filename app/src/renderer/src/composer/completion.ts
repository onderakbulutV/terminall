// Tab in the command field, as in the Python window: one candidate fills the field; several fill their common
// start (when it adds something) and open a list to choose from. DOM-free, so it is tested in node.
import type { Completion } from "@shared/commandBar";

export interface CompletionStep {
  /** The field's new text, when it changes. */
  fill?: string;
  /** The list to show, when there is a choice. */
  menu?: Completion[];
}

export function completionStep(items: Completion[], current: string): CompletionStep {
  if (!items.length) return {};
  if (items.length === 1) return { fill: items[0].value };
  const prefix = commonPrefix(items.map((i) => i.value));
  return prefix.length > current.length ? { fill: prefix, menu: items } : { menu: items };
}

/** The longest start every text shares. */
export function commonPrefix(texts: string[]): string {
  let prefix = texts[0] ?? "";
  for (const t of texts) while (!t.startsWith(prefix)) prefix = prefix.slice(0, -1);
  return prefix;
}

/** The next active index in a list of `count`, round the ends. */
export const cycle = (active: number, step: number, count: number): number =>
  (count ? (active + step + count) % count : 0);
