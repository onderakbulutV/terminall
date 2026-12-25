// Version numbers in names and paths, compared part by part ("5.10" is newer than "5.9").

/** The first version number in a text ("Opus 5.6" → "5.6"), "" when it has none. */
export const versionIn = (text: string): string => /\d+(?:\.\d+)*/.exec(text)?.[0] ?? "";

/** Below 0 when `a` is older than `b`, above 0 when newer, 0 when the same. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const by = (x[i] ?? 0) - (y[i] ?? 0);
    if (by) return by;
  }
  return 0;
}
