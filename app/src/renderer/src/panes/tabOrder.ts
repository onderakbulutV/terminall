// Where a dragged tab lands along the top. DOM-free, so it is tested in node.

/** The place (among the tabs without the dragged one) a tab dropped on `target` takes: before it, or after it when
 *  dropped on its right half. */
export function dropIndex(ids: string[], dragged: string, target: string, after: boolean): number {
  const rest = ids.filter((id) => id !== dragged);
  const at = rest.indexOf(target);
  return at < 0 ? rest.length : at + (after ? 1 : 0);
}
