// Where Tab goes inside a dialog: round from the last control to the first, and back with Shift.
export function nextFocus(index: number, count: number, back: boolean): number {
  if (count <= 0) return -1;
  if (index < 0) return back ? count - 1 : 0;
  return back ? (index - 1 + count) % count : (index + 1) % count;
}
