// Small pieces of the reports' Markdown.
import { oneLine } from "@shared/format";
import type { ToolEvent } from "../claude/transcript";
import { hm } from "../timeline/localTime";

export const MAX_PROMPTS = 12;
export const MAX_FILES = 20;

/** A commit as the reports list it. */
export interface Commit {
  hash: string;
  ts: number;
  subject: string;
  claude: boolean;     // Claude co-authored it
}

const dollars = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  roundingMode: "halfEven",
});

/** "1 prompt", "3 prompts". */
export const plural = (n: number, word: string) => `${n} ${word}` + (n === 1 ? "" : "s");

/** "1,234.50" */
export const money = (cost: number) => dollars.format(cost);

/** The last folder of a path. */
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** "- 14:05 add a health check endpoint" for each prompt, at most MAX_PROMPTS. */
export function askedLines(prompts: ToolEvent[]): string[] {
  const lines = prompts.slice(0, MAX_PROMPTS).map((e) => `- ${hm(e.ts)} ${oneLine(e.text, 140)}`);
  if (prompts.length > MAX_PROMPTS) lines.push(`- … and ${prompts.length - MAX_PROMPTS} more`);
  return lines;
}

/** "- 14:07 `abc1234` Add a health check." */
export function commitLine(c: Commit, mark = ""): string {
  return `- ${hm(c.ts)} \`${c.hash.slice(0, 7)}\` ${mark}${oneLine(c.subject, 120)}`;
}
