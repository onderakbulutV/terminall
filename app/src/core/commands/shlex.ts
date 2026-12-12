// Splitting a command line into words as a POSIX shell would (Python's shlex.split): 'single quotes' keep
// everything, "double quotes" let a backslash escape " and \, and outside quotes a backslash escapes
// any character.

export class ShlexError extends Error {}

/** The words of `line`. Throws ShlexError for an unclosed quote or a backslash at the very end. */
export function shlexSplit(line: string): string[] {
  const words: string[] = [];
  let word = "";
  let inWord = false;
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") {
      if (inWord) words.push(word);
      [word, inWord, i] = ["", false, i + 1];
    } else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) throw new ShlexError("No closing quotation");
      [word, inWord, i] = [word + line.slice(i + 1, end), true, end + 1];
    } else if (c === '"') {
      const { text, next } = doubleQuoted(line, i + 1);
      [word, inWord, i] = [word + text, true, next];
    } else if (c === "\\") {
      if (i + 1 >= line.length) throw new ShlexError("No escaped character");
      [word, inWord, i] = [word + line[i + 1], true, i + 2];
    } else {
      [word, inWord, i] = [word + c, true, i + 1];
    }
  }
  if (inWord) words.push(word);
  return words;
}

/** The text of a double-quoted part starting at `start` (after the quote), and where reading goes on. */
function doubleQuoted(line: string, start: number): { text: string; next: number } {
  let text = "";
  for (let i = start; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') return { text, next: i + 1 };
    if (c === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) {
      text += line[i + 1];
      i += 1;
    } else {
      text += c;
    }
  }
  throw new ShlexError("No closing quotation");
}
