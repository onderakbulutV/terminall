// What terminALL checks before it pushes an agent's branch or opens its pull request. The sensitive scan always runs:
// this Mac's home folder and user name, the git name and email, secrets shaped like keys or tokens, private keys,
// .env files and links (symlinks). The style rules can be turned off in Settings › Agents: each commit message one
// English sentence, no trailer lines, and nothing about where or how the change was tried.

/** Who the person on this Mac is, to keep out of what is pushed. */
export interface GateWho {
  home: string;
  user: string;
  /** git's user.name and user.email in the repository. */
  names: string[];
  /** The repository's own "owner/name" on GitHub: its owner may appear inside it. */
  slug: string;
}

/** One commit that would be pushed. */
export interface PushedCommit {
  sha: string;
  message: string;
  /** The lines it adds. */
  added: string[];
  /** The paths it adds or changes. */
  files: string[];
  /** The paths it adds as links (git mode 120000). */
  links: string[];
}

const SECRETS: readonly [RegExp, string][] = [
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "a GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/, "a GitHub token"],
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/, "an API key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "a cloud access key"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "an app token"],
  [new RegExp("-----BEGIN [A-Z ]*PRIV" + "ATE KEY-----"), "a private key"],
];

const SECRET_FILES = /(^|\/)(\.env(\.(?!example$|sample$|template$)[\w.-]+)?|id_(rsa|ed25519|ecdsa)|[^/]+\.(pem|p12|key))$/;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` with anything shaped like a key or token, and the home folder, replaced by a placeholder. */
export function masked(text: string, home: string): string {
  let out = home.length > 1 ? text.split(home).join("~") : text;
  for (const [pattern] of SECRETS) out = out.replace(new RegExp(pattern.source, "g"), "[hidden]");
  return out;
}

/** What in `text` would show who you are or a secret, in a few words each ("this Mac's home folder"); none: []. */
export function sensitiveIn(text: string, who: GateWho): string[] {
  const found = new Set<string>();
  if (who.home.length > 1 && text.includes(who.home)) found.add("this Mac's home folder");
  let cleared = who.home.length > 1 ? text.split(who.home).join(" ") : text;   // the home folder is told once
  if (who.slug) cleared = cleared.split(who.slug).join(" ");
  // the user name only where it names a place or an address ("/home/pat", "pat@host", "~pat"), so a common word passes
  if (who.user.length >= 2 && new RegExp(`([/\\\\~]${escape(who.user)}($|[^A-Za-z0-9._-]))|(^|[^A-Za-z0-9._-])${escape(who.user)}@`, "i").test(cleared)) {
    found.add("your user name on this Mac");
  }
  for (const n of who.names) {
    const name = n.trim();
    const email = name.includes("@");
    if ((email || name.length >= 4) && new RegExp(`(^|[^A-Za-z0-9])${escape(name)}($|[^A-Za-z0-9])`, "i").test(cleared)) found.add("your git name or email");
  }
  for (const [pattern, what] of SECRETS) if (pattern.test(text)) found.add(what);
  return [...found];
}

const WHERE_OR_HOW = /\b(tested|locally|on this mac|on my mac|on my machine|in the demo|in the worktree|after a probe|in a probe|manually checked)\b/i;
const NOT_ENGLISH = /[çğıöşüÇĞİÖŞÜ]/;
const TRAILER = /^[A-Za-z][A-Za-z-]*:\s+\S/;
const NOT_SAID = /\b(generated (with|by)|co-authored-by|(codex|claude) review)\b/i;

/** How a commit message breaks the style rules; none: []. */
export function messageStyle(message: string): string[] {
  const lines = message.replace(/\s+$/, "").split("\n");
  const subject = lines[0]?.trim() ?? "";
  const out: string[] = [];
  if (!subject) return ["it has no message"];
  if (lines.slice(1).some((l) => TRAILER.test(l.trim()))) out.push("it has a trailer line");
  else if (lines.length > 1) out.push("it is longer than one line");
  const ends = subject.match(/[.!?](?=\s|$)/g)?.length ?? 0;
  if (!/[.!?]$/.test(subject)) out.push("it doesn't end as a sentence");
  else if (ends > 1) out.push("it is more than one sentence");
  if (NOT_ENGLISH.test(message)) out.push("it isn't in English");
  if (WHERE_OR_HOW.test(message)) out.push("it says where or how the change was tried");
  if (NOT_SAID.test(message)) out.push("it credits a tool or a review");
  return out;
}

/** How a pull request's title and description break the style rules; none: []. */
export function pullStyle(title: string, body: string): string[] {
  const out: string[] = [];
  if (!title.trim()) out.push("the title is empty");
  const text = `${title}\n${body}`;
  if (NOT_ENGLISH.test(text)) out.push("it isn't in English");
  if (WHERE_OR_HOW.test(text)) out.push("it says where or how the change was tried");
  if (NOT_SAID.test(text)) out.push("it credits a tool or a review");
  return out;
}

/** Everything that stops a push of these commits: one line each, naming the commit ("a1b2c3d: …"); none: []. */
export function commitProblems(commits: readonly PushedCommit[], who: GateWho, style: boolean): string[] {
  const out: string[] = [];
  for (const c of commits) {
    const at = c.sha.slice(0, 7);
    const say = (what: string) => out.push(`${at}: ${what}`);
    for (const s of sensitiveIn(c.message, who)) say(`its message holds ${s}`);
    if (style) for (const s of messageStyle(c.message)) say(`its message breaks the commit rules: ${s}`);
    for (const s of sensitiveIn(c.added.join("\n"), who)) say(`it adds ${s}`);
    for (const l of c.links) say(`it adds a link (symlink): ${l}`);
    for (const f of c.files) if (SECRET_FILES.test(f)) say(`it adds a file that holds secrets: ${f}`);
  }
  return out;
}

/** Everything that stops opening a pull request with this title and description; none: []. */
export function pullProblems(title: string, body: string, who: GateWho, style: boolean): string[] {
  const out = sensitiveIn(`${title}\n${body}`, who).map((s) => `the title or description holds ${s}`);
  if (style) out.push(...pullStyle(title, body).map((s) => s.replace(/^it /, "the title or description ")));
  return out;
}
