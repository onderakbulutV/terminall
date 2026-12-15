export const nearEnd = (scrollHeight: number, scrollTop: number, clientHeight: number): boolean =>
  scrollHeight - scrollTop - clientHeight < 40;

// Only scrolling up lets go: growth and our own scroll to the end move scrollTop down or not at all.
export function followsAfterScroll(following: boolean, before: number, scrollTop: number, scrollHeight: number, clientHeight: number): boolean {
  if (nearEnd(scrollHeight, scrollTop, clientHeight)) return true;
  return scrollTop < before - 1 ? false : following;
}
