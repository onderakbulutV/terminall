// Words put into a field at the cursor, as if typed. DOM-free, so it is tested in node.

/** `text` in place of `value`'s selection (`start` to `end`), with a space before and after only where one is
 *  missing. Returns the new value and where the cursor goes. */
export function insertText(value: string, start: number, end: number, text: string): { value: string; cursor: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = !after || !/^[\s.,;:!?)]/.test(after) ? " " : "";
  return { value: before + lead + text + trail + after, cursor: (before + lead + text + trail).length };
}
