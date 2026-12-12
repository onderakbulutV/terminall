// Reading JSON written by other programs: every field is checked, and anything unexpected reads as empty.

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const obj = (value: unknown): Json => (isObject(value) ? value : {});

export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const str = (value: unknown): string => (typeof value === "string" ? value : "");

export const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** One line of JSON, or undefined when it isn't valid JSON. */
export function parseLine(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
