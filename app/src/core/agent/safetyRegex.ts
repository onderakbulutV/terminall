// Python regular expressions, read the way Python reads them. The safety check's rules are written in Python's
// syntax (copied from terminALL's Python app); a few of its tokens mean something else in JavaScript, so they are
// rewritten here, once, instead of by hand in every rule:
//   \b   Python's word boundary counts every letter and digit as a word character, JavaScript's only ASCII ones
//   \s   Python's whitespace is a slightly different set of characters (\S likewise)
//   .    Python's stops only at "\n"; JavaScript's also at "\r", "\u2028" and "\u2029"
//   $    Python's (without MULTILINE) also matches just before a newline that ends the text
//   (?i) a leading inline flag isn't JavaScript syntax: it becomes the "i" flag
// Tokens whose meaning differs and that the rules don't use (\d, \w, \B and their kind) are refused, so a rule
// added later can't change meaning silently.

const WORD = String.raw`[\p{L}\p{N}_]`;
const SPACE = String.raw`\t\n\v\f\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000`;

const OUTSIDE: Record<string, string> = {
  b: `(?:(?<=${WORD})(?!${WORD})|(?<!${WORD})(?=${WORD}))`,
  s: `[${SPACE}]`,
  S: `[^${SPACE}]`,
};
const REFUSED = new Set(["d", "D", "w", "W", "B", "A", "Z", "z", "G"]);

/** A JavaScript RegExp that matches what Python's re.compile(source) matches (flags: extra JavaScript flags). */
export function pythonRegex(source: string, flags = ""): RegExp {
  let rest = source;
  let extra = flags;
  if (rest.startsWith("(?i)")) {
    rest = rest.slice(4);
    extra += "i";
  }
  return new RegExp(translate(rest), extra + "u");
}

function translate(source: string): string {
  let out = "";
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      const next = source[++i] ?? "";
      if (REFUSED.has(next) || (inClass && next in OUTSIDE)) throw new Error(`Unsupported Python regex token \\${next} in ${source}`);
      out += !inClass && next in OUTSIDE ? OUTSIDE[next] : "\\" + next;
    } else if (inClass) {
      out += c;
      if (c === "]") inClass = false;
    } else if (c === "[") {
      inClass = true;
      out += c;
      if (source[i + 1] === "^") out += source[++i];
      if (source[i + 1] === "]") out += "\\" + source[++i];   // a "]" first in a class is a plain "]" in Python
    } else if (c === ".") {
      out += "[^\\n]";
    } else if (c === "$") {
      out += "(?=\\n?$)";
    } else {
      out += c;
    }
  }
  return out;
}
