// A small TOML reader for config.toml: [sections], bare or quoted keys, strings, numbers, booleans and
// arrays (over several lines too), with comments. Anything else (dates, inline tables, dotted names,
// arrays of tables, multi-line strings) is refused with an error rather than read wrongly.

export type TomlValue = string | number | boolean | TomlValue[] | TomlTable;
export interface TomlTable {
  [key: string]: TomlValue;
}

export class TomlError extends Error {}

/** The tables and values of a TOML text. Throws TomlError, with the line and column, when it can't. */
export function parseToml(text: string): TomlTable {
  return new Parser(text).document();
}

/** A table without a prototype, so a key such as "__proto__" is just a key. */
const table = (): TomlTable => Object.create(null) as TomlTable;

const BARE_KEY = /[A-Za-z0-9_-]+/y;
const BOOL = /(?:true|false)/y;
const NUMBER = new RegExp(
  "[+-]?(?:inf|nan)" +
  "|0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*" +
  "|[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?",
  "y",
);
const ESCAPES: Record<string, string> = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };

class Parser {
  private pos = 0;

  constructor(private readonly s: string) {}

  document(): TomlTable {
    const root = table();
    let current = root;
    for (;;) {
      this.skipBlank();
      if (this.pos >= this.s.length) return root;
      current = this.peek() === "[" ? this.header(root) : (this.keyValue(current), current);
      this.endOfLine();
    }
  }

  private header(root: TomlTable): TomlTable {
    this.pos += 1;
    if (this.peek() === "[") this.fail("Arrays of tables aren't supported");
    this.skipSpaces();
    const name = this.key();
    this.skipSpaces();
    if (this.peek() === ".") this.fail("Dotted section names aren't supported");
    this.expect("]", "Expected ']' at the end of a section name");
    if (Object.hasOwn(root, name)) this.fail(`[${name}] is defined twice`);
    const t = table();
    root[name] = t;
    return t;
  }

  private keyValue(t: TomlTable): void {
    const key = this.key();
    this.skipSpaces();
    if (this.peek() === ".") this.fail("Dotted keys aren't supported");
    this.expect("=", "Expected '=' after a key");
    this.skipSpaces();
    const value = this.value();
    if (Object.hasOwn(t, key)) this.fail(`${key} is set twice`);
    t[key] = value;
  }

  private key(): string {
    const c = this.peek();
    if (c === '"') return this.basicString();
    if (c === "'") return this.literalString();
    const bare = this.match(BARE_KEY);
    if (!bare) this.fail("Invalid key");
    return bare;
  }

  private value(): TomlValue {
    const c = this.peek();
    if (c === '"' || c === "'") {
      if (this.s.startsWith(c.repeat(3), this.pos)) this.fail("Multi-line strings aren't supported");
      return c === '"' ? this.basicString() : this.literalString();
    }
    if (c === "[") return this.array();
    if (c === "{") this.fail("Inline tables aren't supported");
    const bool = this.match(BOOL);
    if (bool) return this.delimited(bool === "true");
    const number = this.match(NUMBER);
    if (number) return this.delimited(toNumber(number));
    return this.fail("Invalid value");
  }

  /** A value must end at a delimiter: "2026-01-01" or "12abc" isn't read as the number in front. */
  private delimited<T>(value: T): T {
    const next = this.peek();
    if (next !== "" && !" \t\r\n#,]".includes(next)) this.fail("Invalid value");
    return value;
  }

  private array(): TomlValue[] {
    this.pos += 1;
    const out: TomlValue[] = [];
    for (;;) {
      this.skipBlank();
      if (this.peek() === "]") break;
      out.push(this.value());
      this.skipBlank();
      if (this.peek() === ",") this.pos += 1;
      else if (this.peek() !== "]") this.fail("Expected ',' or ']' in an array");
    }
    this.pos += 1;
    return out;
  }

  private basicString(): string {
    this.pos += 1;
    let out = "";
    for (;;) {
      const c = this.s[this.pos];
      if (c === undefined || c === "\n") this.fail("Unterminated string");
      this.pos += 1;
      if (c === '"') return out;
      if (c === "\\") out += this.escape();
      else if ((c < " " && c !== "\t") || c === "\x7f") this.fail("Control characters aren't allowed in strings");
      else out += c;
    }
  }

  private escape(): string {
    const c = this.s[this.pos] ?? "";
    this.pos += 1;
    if (Object.hasOwn(ESCAPES, c)) return ESCAPES[c];
    const size = c === "u" ? 4 : c === "U" ? 8 : 0;
    const hex = this.s.slice(this.pos, this.pos + size);
    if (!size || !/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== size) this.fail("Invalid escape in a string");
    const code = parseInt(hex, 16);
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) this.fail("Invalid escape in a string");
    this.pos += size;
    return String.fromCodePoint(code);
  }

  private literalString(): string {
    const end = this.s.indexOf("'", this.pos + 1);
    const newline = this.s.indexOf("\n", this.pos + 1);
    if (end < 0 || (newline >= 0 && newline < end)) this.fail("Unterminated string");
    const out = this.s.slice(this.pos + 1, end);
    this.pos = end + 1;
    return out;
  }

  /** Spaces and tabs. */
  private skipSpaces(): void {
    while (this.peek() === " " || this.peek() === "\t") this.pos += 1;
  }

  /** Spaces, newlines and comments. */
  private skipBlank(): void {
    for (;;) {
      const c = this.peek();
      if (c === " " || c === "\t" || c === "\n" || c === "\r") this.pos += 1;
      else if (c === "#") this.skipComment();
      else return;
    }
  }

  private skipComment(): void {
    const end = this.s.indexOf("\n", this.pos);
    this.pos = end < 0 ? this.s.length : end;
  }

  private endOfLine(): void {
    this.skipSpaces();
    if (this.peek() === "#") this.skipComment();
    if (this.s.startsWith("\r\n", this.pos)) this.pos += 2;
    else if (this.peek() === "\n") this.pos += 1;
    else if (this.pos < this.s.length) this.fail("Expected the end of the line");
  }

  private peek(): string {
    return this.s[this.pos] ?? "";
  }

  private expect(c: string, message: string): void {
    if (this.peek() !== c) this.fail(message);
    this.pos += 1;
  }

  private match(re: RegExp): string {
    re.lastIndex = this.pos;
    const m = re.exec(this.s);
    if (!m) return "";
    this.pos += m[0].length;
    return m[0];
  }

  private fail(message: string): never {
    const before = this.s.slice(0, this.pos).split("\n");
    throw new TomlError(`${message} (at line ${before.length}, column ${before[before.length - 1].length + 1})`);
  }
}

function toNumber(text: string): number {
  const t = text.replace(/_/g, "");
  if (/^[+-]?inf$/.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(t)) return NaN;
  return Number(t);                                   // decimal, 0x…, 0o… and 0b… alike
}
