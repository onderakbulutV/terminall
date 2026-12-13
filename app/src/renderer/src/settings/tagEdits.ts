// Settings › Tags without the page (DOM-free): a session's tags after a click, and its saves in order.
import type { TagAssignment, TagInfo } from "@shared/tags";

/** The row's tag ids with `id` put on or taken off, in the tag list's order. */
export function flipTag(on: readonly string[], id: string, tags: readonly TagInfo[]): string[] {
  const next = on.includes(id) ? on.filter((t) => t !== id) : [...on, id];
  return tags.map((t) => t.id).filter((t) => next.includes(t));
}

/** A tag's count after it was put on (+1) or taken off (-1) a session. */
export const recount = (tags: TagInfo[], id: string, step: number): TagInfo[] =>
  tags.map((t) => (t.id === id ? { ...t, count: Math.max(0, t.count + step) } : t));

/** One row's saves, one at a time and in the order they were made: each sends the whole list as it was right
 *  after its click, so a slow earlier save can't land after a later one. */
export function saveQueue(save: (ids: string[]) => Promise<TagAssignment>): (ids: string[]) => Promise<TagAssignment> {
  let last: Promise<unknown> = Promise.resolve();
  const failed: TagAssignment = { on: [], error: "The tags couldn't be saved." };
  return (ids) => {
    const list = [...ids];
    const run = last.then(() => save(list)).then((r) => r ?? failed, () => failed);
    last = run;
    return run;
  };
}
