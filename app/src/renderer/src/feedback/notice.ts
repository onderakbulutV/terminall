// What a message in the corner says and how long it stays: a short title, and when there is more, one short line of
// detail, with each tone's own time. Long texts are split there, so no message grows into a paragraph. Plain data
// in, plain data out: tested in node.
import { clipWords } from "@shared/problems";

/** info: something you may like to know; success: it worked; warning: it didn't, and you can do something about it;
 *  error: something failed. */
export type Tone = "info" | "success" | "warning" | "error";

export interface Notice {
  tone: Tone;
  title: string;
  /** One short line under the title ("" when the title says it all). */
  detail: string;
}

/** How long each tone stays, in seconds (a problem stays longer, to be read). */
export const SECONDS: Record<Tone, number> = { info: 4, success: 3, warning: 6, error: 8 };

export const TITLE_MAX = 80;
export const DETAIL_MAX = 140;

/** Where a long text splits into a title and a detail: after its first sentence, or at a colon or a dash. */
const SPLIT = /^(.{12,}?[.!?])\s+(\S[\s\S]*)$|^(.{8,}?)(?::|\s—)\s+(\S[\s\S]*)$/;

/** "the disk is full" → "The disk is full": a message on its own starts as a sentence; a name stays as it is
 *  ("terminALL", "csv-export-for-orders", "~/code"). */
const sentence = (text: string): string => (/^[a-z]+(?![\w./~-])/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text);

export function shapeNotice(tone: Tone, text: string, detail = ""): Notice {
  const title = sentence(text.trim().replace(/\s+/g, " "));
  const more = sentence(detail.trim().replace(/\s+/g, " "));
  if (more) return { tone, title: clipWords(title, TITLE_MAX), detail: clipWords(more, DETAIL_MAX) };
  if (title.length <= TITLE_MAX) return { tone, title, detail: "" };
  const m = SPLIT.exec(title);
  const head = m ? (m[1] ?? m[3]) : "";
  const rest = m ? (m[2] ?? m[4]) : "";
  return head && head.length <= TITLE_MAX
    ? { tone, title: head, detail: clipWords(sentence(rest), DETAIL_MAX) }
    : { tone, title: clipWords(title, TITLE_MAX), detail: "" };
}

/** Whether two notices say the same thing (the second one isn't shown again). */
export const sameNotice = (a: Notice, b: Notice): boolean => a.tone === b.tone && a.title === b.title && a.detail === b.detail;
