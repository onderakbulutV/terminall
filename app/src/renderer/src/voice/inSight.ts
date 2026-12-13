// Whether a text box can be seen now: drawn, and not under a view or another layer.

/** True when `box` is drawn and the point at its middle shows it (a view over it, or a hidden tab, hides it).
 *  The dictation layer takes no pointer, so it never hides the field it sits in. */
export function inSight(box: Element | null | undefined): box is HTMLElement {
  if (!(box instanceof HTMLElement) || box.offsetParent === null) return false;
  const r = box.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return Boolean(at && (at === box || box.contains(at)));
}
