// What else auto mode leaves for you, beside safety.ts's rules: a request that reads your secrets, sends something out,
// runs what it just downloaded, would start by itself later, or changes what an agent may do. Read from the text, so it
// catches the usual ways, not every way; Claude Code's steps also run inside a fence (runs/fence.ts).
import { expandUser, join, type PathEnv } from "./safetyPaths";
import { tokens } from "./safetyDeletes";

const HOME = String.raw`(?:~|\$HOME|\$\{HOME\}|\/Users\/[^/\s"']+)`;
const START = String.raw`(?:^|[\s"'=:@<(,])`;
/** Folders and files in the home folder that hold keys and sign-ins. */
const SECRET_PLACES = String.raw`(?:\.ssh|\.aws|\.gnupg|\.kube|\.azure|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.docker\/config|\.config\/(?:gcloud|gh)|Library\/Keychains|\.claude\/\.credentials|\.claude\.json|\.codex\/auth|\.grok\/auth)`;
/** .env and its kin, not the samples a project shares. */
const ENV_FILE = String.raw`\.env(?!\.(?:example|sample|template|dist|test)\b)(?:\.[\w-]+)?`;
const LOCAL = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/?#]|$)/i;

const READS_SECRETS = [new RegExp(`${START}${HOME}\\/${SECRET_PLACES}`), new RegExp(`${START}(?:[^\\s"'=:@<(,]*\\/)?${ENV_FILE}(?=$|[\\s"';|&)<>,])`),
  /\bid_(?:rsa|ed25519|ecdsa)\b(?!\.pub)/, /\bgh\s+auth\s+token\b/, /\bsecurity\s+(?:export|unlock)-?/];
/** A .env a program is given, or that is only looked for: nothing of it is shown. */
const LOADS_ENV = new RegExp(String.raw`(?:(?:^|[;&|(\n]\s*)(?:source|\.)\s+|--env-file(?:-if-exists)?[= ]|(?:\[|\btest)\s+(?:!\s+)?-[efs]\s+|\bls\s+(?:-\w+\s+)*|\bgit\s+check-ignore\s+(?:-\w+\s+)*)["']?(?:\.\/)?${ENV_FILE}["']?(?=$|[\s;&|)\]])`, "g");
const SECRET_PATH = new RegExp(`(?:^|/)${ENV_FILE}$|/(?:id_(?:rsa|ed25519|ecdsa)|[^/]+\\.(?:pem|p12|key))$`);

const FETCH = /\b(?:curl|wget)\b/;
const SENDS = /\s(?:-d|--data(?:-\w+)*|-F|--form(?:-\w+)?|--json|-T|--upload-file|--post-(?:data|file)|--body-(?:data|file))(?=[\s=@"'$]|$)|\s-X\s*["']?(?:POST|PUT|PATCH|DELETE)\b|--(?:request|method)[= ]["']?(?:POST|PUT|PATCH|DELETE)\b/i;
const REMOTE_SHELL = /(?:^|[;&|(\n]\s*)(?:scp|sftp|ssh|nc|ncat|netcat|telnet|socat|ftp)\s([^;&|\n]*)|(?:^|[;&|(\n]\s*)rsync\s[^;&|\n]*?\s(?:[\w.-]+@)?[\w.-]+:/;
const RUNS_DOWNLOAD = [/\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+)?(?:python3?|node|ruby|perl|osascript)\s*(?:-\s*)?(?:$|[;&|\n])/,
  /\b(?:curl|wget)\b[\s\S]*?(?:&&|;|\n)\s*(?:(?:ba|z|da|k)?sh\s+[^-\s]|source\s|\.\s+\S|chmod\s+(?:\S*x|7\d\d)\b)/, /(?:\beval\b|\b(?:ba|z|da|k)?sh\s+-c)\s+["']?(?:\$\(|`)\s*(?:curl|wget)\b/];
const INLINE = /\b(?:python3?|node|ruby|perl|php|deno|bun)\b[^;&|\n]*?(?:\s-(?:c|e|r|p|pe)\b|\s--eval\b|\seval\b|\s-?\s*<<)/;
const INLINE_NET = /\burllib|\brequests\.|\bhttpx?\b|\bhttps?\.(?:get|request)|\bsocket\b|\bfetch\s*\(|Net::HTTP|XMLHttpRequest/;
const INLINE_HARM = /\brmtree\b|\brm(?:dir)?(?:Sync)?\s*\(|\bunlink(?:Sync)?\b|\bos\.(?:remove|system|popen)\b|\bsubprocess\b|\bchild_process\b|\brm_rf?\b/;
const STARTS_LATER = /Library\/Launch(?:Agents|Daemons)\b|\blaunchctl\b|\bcrontab\b|\bLoginItems?\b|login item/;
const CONTROLS_MAC = /\bosascript\b|\bdefaults\s+(?:write|delete|import)\b|\btccutil\b|\bxattr\s+-\w*[dc]/;
const GIT_SETTINGS = /\bgit\s+(?:-\S+\s+)*config\s+(?!.*--(?:get|list)\b)(?!-l\b)[^;&|\n]*(?:--(?:global|system)|\b(?:core|credential|alias|url|filter|diff|include|includeIf|gpg|remote)\.)/;

/** An agent's own settings, hooks and tools, and terminALL's own (the projects' notes too): what they say decides what an agent may do, or runs by itself. */
const AGENT_FILE = /(?:^|\/)(?:\.claude\/(?:settings(?:\.local)?\.json|hooks\/.*|plugins\/.*)|\.codex\/(?:config\.toml|hooks.*|rules\/.*)|\.grok\/(?:config|settings|hooks).*|\.mcp\.json|\.husky\/.*|\.config\/terminall\/(?:project-notes\/.*|project-commands\.json|agent-(?:inbox|types)\.json|desktop\.json|config\.toml))$/;
export const changesAgent = (path: string): boolean => AGENT_FILE.test(path);

/** Whether `path` holds secrets: a .env, a key, or a sign-in in the home folder. */
export function holdsSecrets(path: string, env: Pick<PathEnv, "home" | "realpath">): boolean {
  const full = env.realpath(join(env.home, expandUser(path, env.home)));
  const inHome = full.startsWith(env.home + "/") ? full.slice(env.home.length + 1) : "";
  return SECRET_PATH.test(full) || new RegExp(`^${SECRET_PLACES}`).test(inHome);
}

/** The addresses a command names; none when they are all on this Mac. */
function outside(text: string): boolean {
  const urls = [...text.matchAll(/(?:https?:\/\/|\blocalhost\b|\b127\.0\.0\.1\b|\[::1\])[^\s"'|;&)]*/gi)].map((m) => m[0]);
  return !urls.length || urls.some((u) => !LOCAL.test(u));
}

/** Why a command is left for you, "" when nothing here holds it. `judge` says whether files may be changed. */
export function commandReach(text: string, judge: (paths: string[]) => string, env: PathEnv, root: string, cwd = ""): string {
  if (READS_SECRETS.some((r) => r.test(text.replace(LOADS_ENV, " ")))) return "it reads a file that may hold secrets";
  if (/(?:^|[;&|\n]\s*)(?:env\s[^;&|\n]*|(?:\w+=\S*\s+)+)gh\s/.test(text)) return "it changes how gh runs";
  if (STARTS_LATER.test(text)) return "it would start something by itself later";
  if (CONTROLS_MAC.test(text)) return "it controls your Mac or its apps";
  if (GIT_SETTINGS.test(text)) return "it changes git's own settings";
  if (RUNS_DOWNLOAD.some((r) => r.test(text)) && outside(text)) return "it runs a script from the internet";
  if (FETCH.test(text) && outside(text) && (SENDS.test(text) || /https?:\/\/[^\s"']*(?:\$|`)/.test(text))) return "it sends data over the internet";
  const remote = REMOTE_SHELL.exec(text);
  if (remote && !/\b(?:localhost|127\.0\.0\.1)\b/.test(remote[1] ?? "")) return "it connects to another computer";
  if (INLINE.test(text)) {
    if (INLINE_HARM.test(text)) return "it runs code that deletes files or starts programs";
    if (INLINE_NET.test(text) && outside(text)) return "it runs code that reaches the internet";
  }
  return judge(written(text, env, root, cwd));
}

const COPIES = new Set(["cp", "mv", "ln", "install", "ditto", "rsync"]);

/** The files a command writes with > or tee, or copies and moves to, as far as they can be told: one that starts with a
 *  variable, or follows a cd that can't be followed, isn't. */
function written(text: string, env: PathEnv, root: string, start: string): string[] {
  const out: string[] = [];
  let words: string[] = [], at: string | null = start ? join(root || env.home, expandUser(start, env.home)) : root || env.home, next = false;
  const place = (w: string): string => {
    const path = expandUser(w.replace(/^\$(?:HOME|\{HOME\})(?=\/|$)/, env.home), env.home);
    if (!path || /^[$`&-]/.test(path) || path.startsWith("/dev/") || /^\d$/.test(path)) return "";
    return path.startsWith("/") ? path : at === null ? "" : join(at, path);
  };
  const end = () => {
    const cmd = (words[0] ?? "").replace(/^.*\//, ""), args = words.slice(1).filter((w) => !w.startsWith("-"));
    if (cmd === "cd" || cmd === "pushd") at = place(args[0] ?? env.home) || null;
    else if (cmd === "tee") out.push(...args.map(place));
    else if (COPIES.has(cmd) && args.length > 1) {
      const to = place(args.at(-1)!);
      // into a folder, the files keep their names
      if (to) out.push(to, ...args.slice(0, -1).map((a) => `${to.replace(/\/$/, "")}/${a.replace(/\/$/, "").replace(/^.*\//, "")}`));
    }
    words = [];
  };
  try {
    for (const t of tokens(text)) {
      if ("op" in t) {
        if (t.op === "redirect") next = t.writes === true;
        else if (t.op !== "heredoc" && t.op !== "herestring") end();
        continue;
      }
      if (next) out.push(place(t.text));
      else words.push(t.text);
      next = false;
    }
    end();
  } catch {
    return out.filter(Boolean);          // a command that can't be read word by word
  }
  return out.filter(Boolean);
}

/** Why reading `path`, or fetching `url`, is left for you. */
export function readingReach(kind: string, detail: string, env: PathEnv, root: string): string {
  const field = (name: string): string => new RegExp(`^${name}: (.*)$`, "m").exec(detail)?.[1] ?? "";
  if (kind === "WebFetch") return field("url").length > 300 ? "it puts a lot of text in a web address" : "";
  for (const path of [field("file_path"), field("notebook_path"), field("path")].filter(Boolean)) {
    if (holdsSecrets(path.startsWith("/") || path.startsWith("~") ? path : join(root || env.home, path), env)) return "it reads a file that may hold secrets";
  }
  return "";
}
