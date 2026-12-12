// Shared pieces of the settings checks: a checked value with what had to be dropped, and short quoting.

/** A valid value built from untrusted input, and what had to be dropped to get it. */
export interface Cleaned<T> {
  value: T;
  problems: string[];
}

/** At most `n` characters (code points, as Python counts them). */
export const cut = (text: string, n: number): string => {
  const chars = [...text];
  return chars.length <= n ? text : chars.slice(0, n).join("");
};

/** The length in code points, as Python's len(). */
export const length = (text: string): number => [...text].length;

/** A value quoted for a problem message, cut to 40 characters: 'neon'. */
export const quote = (value: unknown): string => `'${cut(String(value), 40)}'`;
