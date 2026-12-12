// A tag and the check of its name.

export interface Tag {
  id: string;
  name: string;
}

export const MAX_NAME = 32;
const CONTROL = /[\x00-\x1f\x7f]/g;

/** A tag name from what the page sent (spaces squeezed), and why it can't be one ("" when it can). */
export function cleanTagName(value: unknown): { name: string; error: string } {
  if (typeof value !== "string") return { name: "", error: "A tag needs a name." };
  const name = value.replace(CONTROL, " ").split(/\s+/).filter(Boolean).join(" ");
  if (!name) return { name: "", error: "A tag needs a name." };
  if ([...name].length > MAX_NAME) return { name: "", error: `Keep tag names to ${MAX_NAME} characters.` };
  return { name, error: "" };
}
