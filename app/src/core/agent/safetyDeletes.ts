// Which deletions auto mode may allow by itself: rm, unlink, rmdir and find's -delete (or -exec rm) whose every
// target is inside the project (or another worktree of its repository) or inside the temporary folder. A target it
// can't place for certain (another variable, a command's output, a "..", after a cd it can't follow, a glob that may
// reach git's own files) counts as one elsewhere, and so does a deletion whose targets it can't see (xargs rm).
import { expandUser, join, type PathEnv } from "./safetyPaths";

/** What a command deletes: nothing, only scratch (project or temporary files), or something elsewhere. "unreadable"
 *  when the command can't be read as a shell would (an open quote, $'…', a brace list). */
export type Deletions = "none" | "scratch" | "elsewhere" | "unreadable";

export interface Word {
  text: string;                 // quotes removed; an expansion is kept as written
  raw: string;                  // as written
  expansions: number;
  /** The variable the word starts with ($tmp or ${tmp}), when that is its first expansion. */
  lead: string;
  glob: boolean;
  tilde: boolean;
  /** What its $(…) and `…` run. */
  inner: string[];
}
interface Op {
  op: string;
  body?: string;                // a here-document's text
  writes?: boolean;             // a > (not a <)
}
type Token = Word | Op;

const DELETERS = new Set(["rm", "unlink", "rmdir"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const RESERVED = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "{", "}", "!", "esac"]);
/** Commands that run the rest of their words, and their options that take a value. */
const WRAPPERS: Record<string, string[]> = { command: [], builtin: [], exec: ["-a"], nohup: [], time: [], noglob: [],
  nice: ["-n"], timeout: ["-s", "-k", "--signal", "--kill-after"], env: ["-u", "--unset", "-C", "--chdir", "-S"] };
const LINE_BREAKS = /[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;
/** Files in a repository's .git folder whose name ends like a file's: a find from the project folder whose name
 *  filter matches one reaches it. */
const GIT_FILES = ["index.lock", "pre-commit.sample", "pack-0123abcd.pack", "pack-0123abcd.idx", "pack-0123abcd.rev",
  "pack-0123abcd.keep", "multi-pack-index", "commit-graph"];
/** A deleter named as a command word, where the reader may or may not have followed it. */
const MENTIONS = /(^|[^\w.\/-])(rm|unlink|rmdir)(?=[\s;&|)]|$)/g;

class Unreadable extends Error {}

const isOp = (t: Token): t is Op => "op" in t;
const base = (cmd: string): string => cmd.slice(cmd.lastIndexOf("/") + 1);
const blank = (text: string): Word => ({ text, raw: text, expansions: 0, lead: "", glob: false, tilde: false, inner: [] });

/** The command's words and operators, read as a POSIX shell reads them (enough to find what it deletes). */
export function tokens(text: string): Token[] {
  const out: Token[] = [];
  const pending: { delimiter: string; tabs: boolean; op: Op }[] = [];
  let i = 0;
  let w: Word | null = null;
  const word = (): Word => (w ??= blank(""));
  const end = () => {
    if (w) out.push(w);
    w = null;
  };
  const expansion = (from: number, to: number, name: string, inner?: string) => {
    const x = word();
    if (x.expansions === 0 && x.text === "" && name) x.lead = name;
    x.expansions += 1;
    x.text += text.slice(from, to);
    if (inner !== undefined) x.inner.push(inner);
  };
  const closeQuote = (j: number): number => {
    while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
    if (j >= text.length) throw new Unreadable();
    return j;
  };
  /** Where the `)` closing a $( that opened before `j` is (quotes inside skipped). */
  const closeParen = (j: number): number => {
    let depth = 1;
    for (; j < text.length; j += 1) {
      const c = text[j];
      if (c === "'") j = text.indexOf("'", j + 1);
      else if (c === '"') j = closeQuote(j + 1);
      else if (c === "\\") j += 1;
      else if (c === "(") depth += 1;
      else if (c === ")" && --depth === 0) return j;
      if (j < 0) break;
    }
    throw new Unreadable();
  };
  /** Reads a $… at `j`; returns where it ends. */
  const dollar = (j: number): number => {
    const next = text[j + 1] ?? "";
    if (next === "'" || next === '"') throw new Unreadable();          // $'…' and $"…" quote by other rules
    if (next === "(") {
      const close = closeParen(j + 2);
      expansion(j, close + 1, "", text.slice(j + 2, close));
      return close + 1;
    }
    if (next === "{") {
      const close = text.indexOf("}", j + 2);
      if (close < 0) throw new Unreadable();
      const name = text.slice(j + 2, close);
      expansion(j, close + 1, /^[A-Za-z_]\w*$/.test(name) ? name : "");
      return close + 1;
    }
    const m = /^(?:[A-Za-z_]\w*|[0-9#?*@$!-])/.exec(text.slice(j + 1));
    if (!m) {
      word().text += "$";
      return j + 1;
    }
    expansion(j, j + 1 + m[0].length, /^[A-Za-z_]/.test(m[0]) ? m[0] : "");
    return j + 1 + m[0].length;
  };
  /** The here-documents begun on the line that ends at `j`: their text is read, and `j` moves past it. */
  const bodies = (j: number): number => {
    for (const doc of pending) {
      const lines: string[] = [];
      let at = j + 1;
      for (;;) {
        if (at > text.length) break;
        const nl = text.indexOf("\n", at);
        const line = text.slice(at, nl < 0 ? text.length : nl);
        at = nl < 0 ? text.length + 1 : nl + 1;
        if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.delimiter) break;
        lines.push(line);
      }
      doc.op.body = lines.join("\n");
      j = at - 1;
    }
    pending.length = 0;
    return j;
  };
  while (i < text.length) {
    const c = text[i];
    const from = i;
    if (c === " " || c === "\t") {
      end();
      i += 1;
    } else if (LINE_BREAKS.test(c)) {
      end();
      i = (pending.length && c === "\n" ? bodies(i) : i) + 1;
      out.push({ op: ";" });
    } else if (c === "#" && !w) {
      while (i < text.length && !LINE_BREAKS.test(text[i])) i += 1;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      if (close < 0) throw new Unreadable();
      word().text += text.slice(i + 1, close);
      i = close + 1;
    } else if (c === '"') {
      const close = closeQuote(i + 1);
      let j = i + 1;
      word();
      while (j < close) {
        if (text[j] === "\\" && '$`"\\\n'.includes(text[j + 1] ?? "")) {
          word().text += text[j + 1];
          j += 2;
        } else if (text[j] === "$") {
          j = dollar(j);
        } else if (text[j] === "`") {
          const tick = text.indexOf("`", j + 1);
          if (tick < 0 || tick > close) throw new Unreadable();
          expansion(j, tick + 1, "", text.slice(j + 1, tick));
          j = tick + 1;
        } else {
          word().text += text[j];
          j += 1;
        }
      }
      i = close + 1;
    } else if (c === "\\") {
      if (text[i + 1] !== "\n") word().text += text[i + 1] ?? "";
      i += 2;
    } else if (c === "$") {
      i = dollar(i);
    } else if (c === "`") {
      const tick = text.indexOf("`", i + 1);
      if (tick < 0) throw new Unreadable();
      expansion(i, tick + 1, "", text.slice(i + 1, tick));
      i = tick + 1;
    } else if (";&|()".includes(c)) {
      end();
      const two = text.slice(i, i + 2);
      const op = ["&&", "||", ";;", "|&"].includes(two) ? two : c;
      out.push({ op });
      i += op.length;
    } else if (c === "<" && text.startsWith("<<<", i)) {
      end();
      out.push({ op: "herestring" });
      i += 3;
    } else if (c === "<" && text.startsWith("<<", i)) {
      end();
      const m = /^<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|<>()]+))/.exec(text.slice(i));
      if (!m) throw new Unreadable();
      const op: Op = { op: "heredoc", body: "" };
      pending.push({ delimiter: m[2] ?? m[3] ?? m[4], tabs: m[1] === "-", op });
      out.push(op);
      i += m[0].length;
    } else if (c === "<" || c === ">") {
      if (/^\d+$/.test((w as Word | null)?.raw ?? "")) w = null;   // 2> : a file descriptor, not a word
      else end();
      let j = i + 1;
      while (j < text.length && ">&|".includes(text[j])) j += 1;
      out.push({ op: "redirect", ...(c === ">" ? { writes: true } : {}) });
      i = j;
    } else {
      const x = word();
      if ("*?[".includes(c)) x.glob = true;
      if (c === "{" && /^\{[^}]*,[^}]*\}/.test(text.slice(i))) throw new Unreadable();
      if (c === "~" && x.raw === "") x.tilde = true;
      x.text += c;
      i += 1;
    }
    if (w && i > from) (w as Word).raw += text.slice(from, i);
  }
  end();
  return out;
}

interface Context {
  places: string[];             // the project and its other worktrees (real paths)
  temps: string[];              // the temporary folders (real paths)
  temp: string;                 // $TMPDIR (real path), "" when unknown
  cwd: string;                  // where the command is (real path), "" when it can't be followed
  scratchVars: Set<string>;
  env: PathEnv;
}

interface Tally {
  found: number;
  followed: number;             // the deleter words it followed (rm …, find -exec rm)
  elsewhere: boolean;
  /** A deleter named where it isn't the command: something runs it that this reader doesn't follow. */
  stray: boolean;
}

/** What `text` deletes. `root` is the project folder; `cwd`, where the command runs when the agent said so. */
export function deletions(text: string, root: string, env: PathEnv, cwd = ""): Deletions {
  const real = root ? env.realpath(root) : "";
  const places = real ? [real, ...(env.worktrees?.(real) ?? []).filter((w) => w !== "/" && w !== env.realpath(env.home))] : [];
  const ctx: Context = { places, temps: env.temps ?? [], temp: env.temp ?? "",
    cwd: cwd ? env.realpath(join(real || env.home, expandUser(cwd, env.home))) : real, scratchVars: new Set(), env };
  const tally: Tally = { found: 0, followed: 0, elsewhere: false, stray: false };
  try {
    script(text, ctx, tally, 0);
  } catch (e) {
    if (e instanceof Unreadable) return "unreadable";
    throw e;
  }
  // a deleter it didn't follow (in a quoted script piped to a shell, on another host…) next to one it did
  const unfollowed = (text.match(MENTIONS) ?? []).length > tally.followed;
  if (tally.elsewhere || (tally.found && (tally.stray || unfollowed))) return "elsewhere";
  return tally.found ? "scratch" : "none";
}

function script(text: string, ctx: Context, tally: Tally, depth: number): void {
  if (depth > 4) throw new Unreadable();
  let words: Word[] = [];
  let input: string[] = [];
  const flush = () => {
    if (words.length) segment(words, ctx, tally, depth, input);
    words = [];
    input = [];
  };
  let next: "word" | "redirect" | "herestring" = "word";
  for (const t of tokens(text)) {
    if (isOp(t)) {
      if (t.op === "redirect" || t.op === "herestring") next = t.op;
      else if (t.op === "heredoc") input.push(t.body ?? "");
      else flush();
      continue;
    }
    for (const inner of t.inner) script(inner, ctx, tally, depth + 1);
    if (next === "herestring") input.push(t.text);
    else if (next === "word") words.push(t);
    next = "word";
  }
  flush();
}

const ASSIGNMENT = /^([A-Za-z_]\w*)=/;

function segment(all: Word[], ctx: Context, tally: Tally, depth: number, input: string[]): void {
  let words = all;
  for (;;) {
    const head = words[0]?.text;
    if (head === undefined) return;
    if (ASSIGNMENT.test(words[0].raw)) {
      assign(words[0], ctx);
      words = words.slice(1);
    } else if (RESERVED.has(head)) {
      words = words.slice(1);
    } else if (Object.hasOwn(WRAPPERS, head)) {
      const valued = WRAPPERS[head];
      words = words.slice(1);
      while (words.length && (words[0].text.startsWith("-") || ASSIGNMENT.test(words[0].raw))) {
        const option = words[0].text;
        if (option === "-S" || option.startsWith("--split-string")) throw new Unreadable();
        if (option === "-C" || option.startsWith("--chdir")) ctx.cwd = "";
        words = words.slice(valued.includes(option) ? 2 : 1);
      }
      if (head === "timeout" && words.length) words = words.slice(1);          // its duration
    } else {
      break;
    }
  }
  const [first, ...args] = words;
  const cmd = base(first.text);
  const strays = (from: Word[]) => {
    if (from.some((a) => DELETERS.has(base(a.text)) || a.text === "-delete")) tally.stray = true;
  };
  if (["export", "local", "declare", "typeset", "readonly"].includes(cmd)) {
    for (const a of args) if (ASSIGNMENT.test(a.raw)) assign(a, ctx);
    return;
  }
  if (cmd === "cd" || cmd === "pushd" || cmd === "popd") return move(cmd, args, ctx);
  if (cmd === "for" || cmd === "select") ctx.scratchVars.delete(args[0]?.text ?? "");      // set to each item in turn
  if (cmd === "read") for (const a of args) if (!a.text.startsWith("-")) ctx.scratchVars.delete(a.text);
  if (DELETERS.has(cmd)) {
    tally.followed += 1;
    return remove(args, ctx, tally);
  }
  if (cmd === "find") return find(args, ctx, tally, depth);
  if (cmd === "xargs") {
    if (args.some((a) => DELETERS.has(base(a.text)) || SHELLS.has(base(a.text)) || base(a.text) === "find")) {
      tally.found += 1;
      tally.elsewhere = true;
    }
    return;
  }
  if (SHELLS.has(cmd)) {
    const c = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a.text));
    if (c >= 0 && args[c + 1]) script(args[c + 1].text, ctx, tally, depth + 1);
    else for (const body of input) script(body, ctx, tally, depth + 1);        // a script given on its input
    return;
  }
  if (cmd === "eval" || cmd === "trap") {
    const body = cmd === "eval" ? args.map((a) => a.text).join(" ") : (args[0]?.text ?? "");
    script(body, ctx, tally, depth + 1);
    return;
  }
  strays(args);
}

/** A literal cd is followed; one it can't follow (a variable, cd -, popd) leaves relative paths unplaced. */
function move(cmd: string, args: Word[], ctx: Context): void {
  const to = args.filter((a) => !a.text.startsWith("-") || a.text === "-");
  if (cmd === "popd" || to.length > 1 || to[0]?.text === "-" || to[0]?.expansions || to[0]?.glob) {
    ctx.cwd = "";
    return;
  }
  const path = to.length ? (to[0].tilde ? expandUser(to[0].text, ctx.env.home) : to[0].text) : ctx.env.home;
  if (!path.startsWith("/") && !ctx.cwd) return;
  ctx.cwd = ctx.env.realpath(join(ctx.cwd, path));
}

/** A variable set to what `mktemp` made in the temporary folder counts as a scratch path; set to anything else, not. */
function assign(word: Word, ctx: Context): void {
  const name = ASSIGNMENT.exec(word.raw)![1];
  if (name === "TMPDIR") ctx.temp = "";
  const m = /^[A-Za-z_]\w*=("?)(?:\$\(\s*mktemp\b([^)]*)\)|`\s*mktemp\b([^`]*)`)\1$/.exec(word.raw);
  if (m && mktempInTemp(m[2] ?? m[3] ?? "")) ctx.scratchVars.add(name);
  else ctx.scratchVars.delete(name);
}

function mktempInTemp(args: string): boolean {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i].replace(/^["']|["']$/g, "");
    if (p === "-t") {
      if ((parts[i + 1] ?? "").includes("/")) return false;
      i += 1;
    } else if (p.startsWith("-")) {
      if (!/^-[dqut]+$/.test(p)) return false;
    } else if (p.includes("/") && !/^(\$TMPDIR|\$\{TMPDIR\}|\$\{TMPDIR:-\/tmp\}|\/tmp)\/[^/]+$/.test(p)) {
      return false;
    }
  }
  return true;
}

function remove(args: Word[], ctx: Context, tally: Tally): void {
  const targets: Word[] = [];
  let options = true;
  for (const a of args) {
    if (options && a.text === "--") options = false;
    else if (options && a.text.startsWith("-") && a.text !== "-") continue;
    else targets.push(a);
  }
  tally.found += 1;
  if (!targets.length || !targets.every((t) => scratch(t, ctx, null))) tally.elsewhere = true;
}

function find(args: Word[], ctx: Context, tally: Tally, depth: number): void {
  const startAt = args.findIndex((a) => /^[-(!)]/.test(a.text));
  const starts = startAt < 0 ? args : args.slice(0, startAt);
  const expr = startAt < 0 ? [] : args.slice(startAt);
  let deletes = expr.some((a) => a.text === "-delete");
  for (let i = 0; i < expr.length; i += 1) {
    if (!["-exec", "-execdir", "-ok", "-okdir"].includes(expr[i].text)) continue;
    let j = i + 1;
    while (j < expr.length && expr[j].text !== ";" && expr[j].text !== "+") j += 1;
    const run = expr.slice(i + 1, j);
    if (run.length && DELETERS.has(base(run[0].text))) {
      deletes = true;
      tally.followed += 1;
    }
    else if (run.length) segment(run, ctx, tally, depth + 1, []);
    i = j;
  }
  if (!deletes) return;
  tally.found += 1;
  // from the project folder only with plain file-ending filters (-name '*.pyc'), none of them negated or or'ed:
  // anything wider reaches git's own files
  const names = expr.flatMap((a, i) => (a.text === "-name" || a.text === "-iname") && expr[i + 1] ? [expr[i + 1].text] : []);
  const plain = names.length && names.every((n) => /^\*\.[A-Za-z0-9_-]+$/.test(n))
    && !expr.some((a) => ["!", "-not", "-o", "-or", ","].includes(a.text));
  const filter = plain ? names.map((n) => globRegex(n, true, true)) : null;
  if (!(starts.length ? starts : [blank(".")]).every((p) => scratch(p, ctx, filter))) tally.elsewhere = true;
}

/** A shell glob as a regular expression. Outside find, * and ? don't match a leading dot. */
function globRegex(glob: string, ignoreCase: boolean, dots: boolean): RegExp {
  const body = glob.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  return new RegExp(dots || glob.startsWith(".") ? `^${body}$` : `^(?!\\.)${body}$`, ignoreCase ? "i" : "");
}

const strictlyInside = (full: string, base: string): boolean => base === "/" ? full !== "/" : full.startsWith(base + "/");

/** Whether deleting `word` touches only the project's files or temporary ones. `names`: find's name filters, which
 *  let it start from the project folder itself as long as none of them reaches git's own files. */
function scratch(word: Word, ctx: Context, names: RegExp[] | null): boolean {
  let path = word.text;
  if (word.expansions) {
    if (word.expansions !== 1 || !word.lead || !path.startsWith("$")) return false;
    const rest = path.slice(path.indexOf(word.lead) + word.lead.length).replace(/^\}/, "");
    if ((rest && !rest.startsWith("/")) || rest.split("/").includes("..")) return false;
    if (ctx.scratchVars.has(word.lead)) return true;
    if (word.lead !== "TMPDIR" || !ctx.temp) return false;
    path = ctx.temp + rest;
  } else if (word.tilde) {
    path = expandUser(path, ctx.env.home);
  }
  if (path.split("/").includes("..")) return false;
  if (!path.startsWith("/") && !ctx.cwd) return false;
  const parts = path.split("/");
  const last = parts.pop() ?? "";
  if (parts.some((p) => /[*?[]/.test(p)) || last.includes("[")) return false;
  const globbed = word.glob && /[*?]/.test(last);
  const target = ctx.env.realpath(join(ctx.cwd || "/", globbed ? parts.join("/") || "." : path));
  if ((target + "/").includes("/.git/") || last === ".git") return false;
  const named = /[A-Za-z0-9_-]/.test(last);
  if (ctx.temps.some((t) => strictlyInside(target, t) || (globbed && target === t && named))) return true;
  return ctx.places.some((p) => {
    if (strictlyInside(target, p)) return !globbed || !globRegex(last, false, false).test(".git");
    if (target !== p) return false;
    if (globbed) return named && !globRegex(last, false, false).test(".git");
    return names !== null && names.every((n) => !GIT_FILES.some((g) => n.test(g)));
  });
}
