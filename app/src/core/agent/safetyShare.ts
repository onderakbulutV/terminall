// Pushing, opening a pull request and merging it, for an agent you let do that: only its own branch, never with force,
// never the main branch, and only the pull request of that branch. A command counts when it is nothing else, read word
// by word; anything beside that is left to safety.ts, which holds it. Before a push, what it would send is looked
// through for keys, as for a delivery (delivery/textGate.ts).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { AgentGithub } from "@shared/agent";
import { sensitiveIn } from "./delivery/textGate";
import { tokens, type Word } from "./safetyDeletes";
import { expandUser, join, type PathEnv } from "./safetyPaths";
import { holdsSecrets } from "./safetyReach";

/** What git says of the folder a push starts in. */
export interface PushFacts {
  branch: string;
  /** The repository's main branch, "" when git doesn't know it. */
  main: string;
  /** Settings that would send a plain push somewhere else, or run something of the project's with it. */
  odd: string;
  /** Files and added lines of the commits origin doesn't have; null when there are too many to look through. */
  sends(): { files: string[]; added: string } | null;
}

export interface ShareEnv {
  facts(cwd: string): PushFacts | null;
  read(path: string): string | null;
}

const MAIN = /^(?:main|master|trunk|develop|development|production|prod|staging|release(?:[/-].*)?|gh-pages)$/i;
const LOOKS = new Set(["view", "checks", "status", "list", "diff"]);
const QUIET = new Set(["-q", "--quiet", "-v", "--verbose", "--porcelain", "--progress", "-u", "--set-upstream"]);
const CREATE: Record<string, boolean> = { "--title": true, "-t": true, "--body": true, "-b": true, "--body-file": true, "-F": true, "--base": true, "-B": true, "--head": true, "-H": true,
  "--draft": false, "-d": false, "--fill": false, "-f": false, "--fill-first": false, "--fill-verbose": false, "--label": true, "-l": true, "--assignee": true, "-a": true, "--reviewer": true, "-r": true, "--milestone": true, "-m": true };
const MERGE: Record<string, boolean> = { "--rebase": false, "-r": false, "--squash": false, "-s": false, "--merge": false, "-m": false, "--auto": false, "--match-head-commit": true,
  "--subject": true, "-t": true, "--body": true, "-b": true };

/** Options and the rest of a command; null when one isn't in `known`. */
function options(args: string[], known: Record<string, boolean>): { with: Map<string, string>; rest: string[] } | string {
  const got = new Map<string, string>(), rest: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (!a.startsWith("-")) { rest.push(a); continue; }
    const eq = a.startsWith("--") ? a.indexOf("=") : -1, name = eq > 0 ? a.slice(0, eq) : a;
    if (!Object.hasOwn(known, name)) return name;
    if (known[name]) got.set(name, eq > 0 ? a.slice(eq + 1) : args[i += 1] ?? "");
    else if (eq > 0) return name;
    else got.set(name, "");
  }
  return { with: got, rest };
}

/** The commands of a line and the folder each starts in; null when it holds anything but plain words, && ; and a | to
 *  a command that only shortens what is shown. */
function parts(text: string, start: string, home: string): { words: string[]; cwd: string }[] | null {
  const out: { words: string[]; cwd: string }[] = [];
  if (text.includes("`")) return null;             // Claude Code would keep it inside the fence, where it can't reach GitHub
  let words: Word[] = [], cwd = start, piped = false, redirect = false, fine = true;
  const end = () => {
    const w = words.map((x) => x.text);
    if (w.length) {
      if (piped) fine &&= ["tail", "head", "cat"].includes(w[0]) && w.slice(1).every((x) => /^-?[n\d]+$/.test(x));
      else if (w[0] === "cd") { fine &&= w.length === 2; cwd = resolve(cwd, expandUser(w[1] ?? "", home)); }
      else out.push({ words: w, cwd });
    }
    words = [];
  };
  try {
    for (const t of tokens(text)) {
      if ("op" in t) {
        if (t.op === "redirect") { redirect = true; continue; }
        if (!["&&", ";", "|"].includes(t.op)) return null;
        end();
        piped = t.op === "|";
      } else if (redirect) {
        if (!["1", "2", "/dev/null"].includes(t.text)) return null;
        redirect = false;
      } else {
        if (t.expansions || t.glob) return null;
        words.push(t);
      }
    }
  } catch { return null; }
  end();
  return fine && out.length ? out : null;
}

const HOLD = {
  force: "it pushes in a way that isn't only adding to its own branch", main: "it pushes to the main branch", other: "it pushes another branch than its own",
  odd: "this repository's settings change what a push does", keys: "it would send what may be a key or a file with secrets", much: "it pushes more than can be looked through",
  repo: "it isn't in a repository whose branches can be read", merge: "it merges a pull request", mine: "it may be about another pull request than its own",
};

/** Why a push, a pull request or a merge is left for you, "" when the agent may run it, null when the command isn't only
 *  that. `own`: the agent's branch. */
export function shareVerdict(text: string, may: AgentGithub, own: string, root: string, paths: PathEnv, env: ShareEnv, start = ""): string | null {
  const all = parts(text, start ? join(root, start) : root, paths.home);
  if (!all) return null;
  if (!all.every(({ words: w }) => (w[0] === "git" && w[1] === "push") || (w[0] === "gh" && w[1] === "pr" && (LOOKS.has(w[2]) || ["create", "merge"].includes(w[2]))))) {
    return null;
  }
  if (all.every(({ words: w }) => w[0] === "gh" && LOOKS.has(w[2]) && w.some((x) => /^(?:-R|--repo)/.test(x)))) return null;
  const base = paths.realpath(root), inside = (p: string) => [base, ...(paths.worktrees?.(base) ?? []).filter((w) => w !== "/" && w !== paths.realpath(paths.home))].some((b) => p === b || p.startsWith(`${b}/`));
  for (const { words, cwd } of all) {
    const at = paths.realpath(cwd);
    if (!inside(at)) return HOLD.repo;
    if (words[0] === "gh" && words.slice(3).some((w) => /^(?:-R|--repo)/.test(w))) return HOLD.mine;
    if (LOOKS.has(words[2]) && words[0] === "gh") continue;
    if (may === "ask") return words[0] === "git" ? "it pushes to a remote" : words[2] === "merge" ? HOLD.merge : "it opens a pull request";
    const facts = env.facts(at);
    if (!facts?.branch) return HOLD.repo;
    if (own && facts.branch !== own) return HOLD.other;
    if (facts.branch === facts.main || MAIN.test(facts.branch)) return HOLD.main;
    const why = words[0] === "git" ? push(words.slice(2), facts, paths.home) : words[2] === "merge" ? merge(words.slice(3), facts, may) : create(words.slice(3), facts, at, paths, env);
    if (why) return why;
  }
  return "";
}

function push(args: string[], facts: PushFacts, home: string): string {
  if (args.some((a) => a.startsWith("-") && !QUIET.has(a))) return HOLD.force;
  const [remote = "origin", ref = facts.branch, ...more] = args.filter((a) => !a.startsWith("-"));
  if (remote !== "origin" || more.length) return HOLD.other;
  const [from, to = from === "HEAD" ? facts.branch : from, ...rest] = ref.split(":");
  if (ref.startsWith("+") || rest.length || !from || !to) return HOLD.force;
  if (![facts.branch, "HEAD"].includes(from) || ![facts.branch, `refs/heads/${facts.branch}`].includes(to)) return MAIN.test(to) || to === facts.main ? HOLD.main : HOLD.other;
  if (facts.odd) return facts.odd;
  const sends = facts.sends();
  if (!sends) return HOLD.much;
  return sends.files.some((f) => holdsSecrets(`/${f}`, { home, realpath: (p) => p })) || leaks(sends.added, home) ? HOLD.keys : "";
}

const leaks = (text: string, home: string): boolean => sensitiveIn(text, { home, user: "", names: [], slug: "" }).length > 0;

function create(args: string[], facts: PushFacts, at: string, paths: PathEnv, env: ShareEnv): string {
  const o = options(args, CREATE);
  if (typeof o === "string" || o.rest.length) return "it opens a pull request in a way that isn't known";
  const head = o.with.get("--head") ?? o.with.get("-H");
  if (head !== undefined && head !== facts.branch) return HOLD.mine;
  const file = o.with.get("--body-file") ?? o.with.get("-F");
  let said = ["--title", "-t", "--body", "-b"].map((k) => o.with.get(k) ?? "").join("\n");
  if (file !== undefined) {
    const path = paths.realpath(join(at, expandUser(file, paths.home)));
    const near = path.startsWith(`${at}/`) || (paths.temps ?? []).some((t) => path.startsWith(`${t}/`));
    const body = near && !holdsSecrets(path, paths) ? env.read(path) : null;
    if (body === null) return "it sends a file that can't be checked";
    said += `\n${body}`;
  }
  return leaks(said, paths.home) ? HOLD.keys : "";
}

function merge(args: string[], facts: PushFacts, may: AgentGithub): string {
  if (may !== "merge") return HOLD.merge;
  const o = options(args, MERGE);
  if (typeof o === "string") return o === "--admin" ? "it merges past the repository's rules" : /^(?:-d|--delete-branch)$/.test(o) ? "it deletes a branch" : "it merges in a way that isn't known";
  return o.rest.length && !(o.rest.length === 1 && o.rest[0] === facts.branch) ? HOLD.mine : "";
}

const MOST = 20_000_000, WAIT = 5000;

/** The real repository, and files up to a pull request's longest description. */
export const realShare: ShareEnv = {
  facts(cwd) {
    const git = (...args: string[]): string | null => {
      try {
        return execFileSync("git", ["-c", "core.fsmonitor=false", "-C", cwd, ...args], { encoding: "utf8", timeout: WAIT, maxBuffer: MOST, stdio: ["ignore", "pipe", "ignore"] }).trim();
      } catch { return null; }
    };
    const branch = git("symbolic-ref", "--quiet", "--short", "HEAD");
    if (!branch) return null;
    const main = (git("symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD") ?? "").replace(/^origin\//, "");
    const set = (git("config", "--get-regexp", "^(push\\.default|push\\.pushoption|push\\.followtags|remote\\.pushdefault|remote\\..*\\.(push|mirror|receivepack|pushurl)|branch\\..*\\.pushremote)$") ?? "")
      .split("\n").filter((l) => l && !/^push\.default (?:simple|current|nothing)$/.test(l) && !/^(?:remote\.pushdefault|branch\..*\.pushremote) origin$/.test(l));
    const hook = git("rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-push");
    const odd = set.length ? HOLD.odd : hook && existsSync(hook) ? "it starts the project's own pre-push command" : "";
    return { branch, main, odd, sends: () => {
      // everything origin doesn't have, commit by commit: a key added and taken out again would be sent too
      const log = git("log", "-p", "--unified=0", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--diff-merges=first-parent", "--format=%B", "HEAD", "--not", "--remotes=origin");
      if (log === null) return null;
      const lines = log.split("\n");
      return { files: lines.flatMap((l) => /^\+\+\+ b\/(.+?)\t?$/.exec(l)?.[1] ?? []), added: lines.filter((l) => !/^(?:-|\+\+\+ )/.test(l)).join("\n") };
    } };
  },
  read(path) {
    try { return statSync(path).size > 200_000 ? null : readFileSync(path, "utf8"); } catch { return null; }
  },
};
