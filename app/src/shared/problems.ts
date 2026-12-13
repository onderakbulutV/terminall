// How a problem reads in the window, wherever it came from: one short, plain sentence (no stack, no "Error:", no
// internal names), with the system's error codes put in words. The main process and the window both use it, so a
// failure says the same thing whichever side noticed it. Plain data in, plain text out: tested in node.

/** The longest a problem's text gets; the rest is cut at a word. */
export const PROBLEM_MAX = 140;

const CODES: Record<string, string> = {
  ENOENT: "The file or folder isn't there.",
  EACCES: "terminALL isn't allowed to do that.",
  EPERM: "terminALL isn't allowed to do that.",
  EEXIST: "Something with that name is already there.",
  EBUSY: "It's in use. Try again in a moment.",
  ETIMEDOUT: "It took too long. Try again.",
  ECONNREFUSED: "Couldn't connect. Try again.",
  ECONNRESET: "The connection dropped. Try again.",
  ENOTFOUND: "Couldn't reach the network.",
  ENOSPC: "The disk is full.",
};

/** What the error or text says, without the parts only a developer reads. */
function rawText(problem: unknown): { text: string; code: string } {
  if (problem instanceof Error) return { text: problem.message, code: String((problem as { code?: unknown }).code ?? "") };
  if (typeof problem === "string") return { text: problem, code: "" };
  if (typeof problem === "object" && problem !== null) {
    const p = problem as { message?: unknown; error?: unknown; code?: unknown };
    const text = typeof p.message === "string" ? p.message : typeof p.error === "string" ? p.error : "";
    return { text, code: typeof p.code === "string" ? p.code : "" };
  }
  return { text: "", code: "" };
}

/** Cuts `text` to `max` characters at a word, with an ellipsis. */
export function clipWords(text: string, max = PROBLEM_MAX): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:—-]+$/, "")}…`;
}

/** The problem as one short sentence for the window ("" when there is nothing to say); it reads on after a colon
 *  ("Couldn't save: the disk is full"), and a message shown on its own starts with a capital (feedback/notice.ts). */
export function problemText(problem: unknown, max = PROBLEM_MAX): string {
  const { text, code } = rawText(problem);
  const missing = /\bspawn (\S+) ENOENT\b/.exec(text);          // a program that isn't installed
  if (missing) return `${missing[1].split("/").pop()} isn't installed, or isn't on your PATH.`;
  const known = CODES[code] ?? Object.entries(CODES).find(([c]) => new RegExp(`\\b${c}\\b`).test(text))?.[1];
  if (known) return known;
  const plain = text
    .replace(/^Error invoking remote method '[^']*':\s*/i, "")
    .replace(/^(?:Uncaught\s+)?(?:[A-Z][A-Za-z]*Error|Error):\s*/, "")
    .split("\n")[0]
    .replace(/\s+at\s+\S+\s*\(.*$/, "")
    .trim();
  return plain ? clipWords(plain, max) : "";
}
