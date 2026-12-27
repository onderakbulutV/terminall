// The demo's terminals: nothing runs, and `claude` or `codex` plays a short scripted session.
import { basename } from "node:path";
import { CLAUDE_SESSIONS, sessionId } from "./claudeSessions";
import { CODEX_THREAD } from "./codexThread";

const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const VIOLET = "\x1b[35m";
const RESET = "\x1b[0m";
const NL = "\r\n";

/** One step of a scripted session: text printed, or typed a letter at a time, then a pause in ms. */
export type Step = { out: string; wait: number } | { type: string; wait: number };

const line = (text: string, wait = 450): Step => ({ out: text + NL, wait });
const tool = (name: string, what: string, result = "", wait = 700): Step[] => [
  line(`${GREEN}●${RESET} ${BOLD}${name}${RESET} ${what}`, result ? 500 : wait),
  ...(result ? [line(`  ${DIM}└ ${result}${RESET}`, wait)] : []),
];
const header = (agent: string, cwd: string, resumed = ""): Step[] => [
  line(`${VIOLET}${BOLD}${agent}${RESET} ${DIM}· demo session${resumed ? ` · continues ${resumed}` : ""}${RESET}`, 150),
  line(`${DIM}${cwd}${RESET}`, 150),
  line("", 400),
];
const ask = (text: string): Step[] => [{ out: `${BOLD}>${RESET} `, wait: 500 }, { type: text, wait: 600 }, line("", 300), line("", 500)];
/** A reply, wrapped at the terminal's width when it is shown (see DemoTerminal.wrap). */
const reply = (text: string): Step[] => [line(""), line(WRAP + text, 300), line("")];
const WRAP = "\u0000wrap:";

/** What a new session in `folder` is asked to do and does. */
const NEW_WORK: Record<string, { ask: string; steps: Step[]; reply: string }> = {
  "acme-api": {
    ask: "Add a CSV export button to the orders page, with tests",
    steps: [...tool("Read", "app/orders.py"), ...tool("Read", "tests/test_orders.py"), ...tool("Edit", "app/orders.py", "+24 −2"),
      ...tool("Write", "tests/test_export.py", "+38"), ...tool("Bash", "pytest -q", "42 passed in 1.84s", 900)],
    reply: "The orders page has an Export CSV button now. It exports the filtered orders, and the tests cover the header, escaping and an empty list. All 42 tests pass.",
  },
  "docs-site": {
    ask: "Add a page about webhooks to the guide",
    steps: [...tool("Read", "docs/index.md"), ...tool("Write", "docs/webhooks.md", "+64"), ...tool("Bash", "npm run build", "Built 49 pages in 3.1s", 900)],
    reply: "docs/webhooks.md explains how to register a webhook, the events it sends and how to check their signature. The guide links to it, and the site builds.",
  },
  "mobile-app": {
    ask: "Show a retry button when the order list fails to load",
    steps: [...tool("Read", "app/screens/OrderList.tsx"), ...tool("Edit", "app/screens/OrderList.tsx", "+18 −3"),
      ...tool("Bash", "npm test -- OrderList", "7 passed", 900)],
    reply: "When the order list can't load, it now says so and shows a Retry button that loads it again. The OrderList tests pass, a new one included.",
  },
};

const FALLBACK = { ask: "What changed in these projects today?", steps: [...tool("Bash", "git log --since=today --oneline", "5 commits in 3 repositories", 900)],
  reply: "Today: rate limiting in acme-api, a rewritten getting-started guide in docs-site, and a fix for the order list crash in mobile-app." };

/** A new session in `cwd`, scripted. */
export function newSession(agent: "claude" | "codex", cwd: string): Step[] {
  const work = NEW_WORK[basename(cwd)] ?? FALLBACK;
  return [...header(agent === "codex" ? "Codex" : "Claude Code", shortCwd(cwd)), ...ask(work.ask), ...work.steps, ...reply(work.reply)];
}

/** One of the demo's sessions, continued: it picks up where the session stands. */
export function resumedSession(agent: "claude" | "codex", id: string, cwd: string): Step[] {
  const index = CLAUDE_SESSIONS.findIndex((_, i) => sessionId(i) === id);
  const name = agent === "codex" && id === CODEX_THREAD ? "csv-export-for-orders" : CLAUDE_SESSIONS[index]?.name;
  if (!name) return [line(`${YELLOW}No demo session ${id}.${RESET}`), ...newSession(agent, cwd)];
  const top = header(agent === "codex" ? "Codex" : "Claude Code", shortCwd(cwd), name);
  if (name === "docs-site") {
    return [...top, line(`${DIM}> Build the site and deploy a preview${RESET}`, 300), ...tool("Bash", "npm run build", "Built 48 pages in 3.2s", 400),
      line(""), line(`${YELLOW}${BOLD}?${RESET} ${BOLD}Deploy a preview of the docs site?${RESET}`, 250), line(`  1. Yes   2. Yes, and don't ask again   3. No`, 900),
      ...ask("1"), ...tool("Bash", "npm run deploy:preview", "Preview ready: https://preview.example.com/docs-site", 900),
      ...reply("The preview is up at https://preview.example.com/docs-site, with the new getting-started guide and its troubleshooting section.")];
  }
  if (name === "api-refactor") {
    return [...top, line(`${DIM}> Now make the limit configurable per plan and update the docs${RESET}`, 300),
      ...tool("Bash", "pytest -q", "218 passed in 6.4s", 900),
      ...reply("The limit comes from each plan's settings now, 100 requests a minute by default, and the API reference says how to change it. All 218 tests pass.")];
  }
  if (name === "csv-export-for-orders") {
    return [...top, line(`${DIM}> Run the whole test suite${RESET}`, 300), ...tool("Bash", "pytest -q", "42 passed in 1.84s", 900),
      ...reply("The whole suite passes, the export tests included. The CSV export is ready to commit.")];
  }
  return [...top, line(`${DIM}> Fix the crash when the order list is empty${RESET}`, 300),
    ...reply("Fixed: an empty order list shows \"No orders yet\" instead of crashing, with a test for it. What next?")];
}

const shortCwd = (cwd: string): string => {
  const at = cwd.lastIndexOf("/terminall-demo");
  return at >= 0 ? "~" + cwd.slice(at) : cwd;
};

/** What a typed command line plays, from the commands terminALL types to start or continue an agent. */
export function scriptFor(command: string, cwd: string): Step[] | null {
  const words = command.trim().split(/\s+/);
  if (words[0] === "claude") return words[1] === "--resume" && words[2] ? resumedSession("claude", words[2], cwd) : newSession("claude", cwd);
  if (words[0] === "codex") return words[1] === "resume" && words[2] ? resumedSession("codex", words[2], cwd) : newSession("codex", cwd);
  return null;
}

let nextPid = 70001;

/** A terminal of the demo: it has a pseudo-terminal's shape, so the window shows it as any other. */
export class DemoTerminal {
  readonly pid = nextPid++;
  private readonly dataListeners: ((data: string) => void)[] = [];
  private readonly exitListeners: ((event: { exitCode: number }) => void)[] = [];
  private typed = "";
  private queued = "";
  private ready = false;
  private playing: Step[] | null = null;
  private agent = false;                               // a scripted session waits for a message
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ended = false;

  constructor(private readonly cwd: string, private cols = 80, startDelay = 120) {
    this.timer = setTimeout(() => { this.ready = true; this.prompt(); this.take(this.queued); this.queued = ""; }, startDelay);
  }

  onData(listener: (data: string) => void): void { this.dataListeners.push(listener); }
  onExit(listener: (event: { exitCode: number }) => void): void { this.exitListeners.push(listener); }
  resize(cols: number): void { this.cols = cols; }

  write(data: string): void {
    if (this.ended) return;
    if (!this.ready) { this.queued += data; return; }
    this.take(data);
  }

  kill(): void {
    if (this.ended) return;
    this.ended = true;
    if (this.timer) clearTimeout(this.timer);
    setTimeout(() => { for (const l of this.exitListeners) l({ exitCode: 0 }); }, 0);
  }

  private print(data: string): void { for (const l of this.dataListeners) l(data); }

  private prompt(): void { this.print(`${BOLD}${basename(this.cwd)}${RESET} % `); }

  private take(data: string): void {
    for (const ch of data) {
      if (ch === "\x03") { this.stop(); continue; }
      if (this.playing) continue;                        // a session plays: typing waits for it
      if (ch === "\r" || ch === "\n") this.run();
      else if (ch === "\x7f") { if (this.typed) { this.typed = this.typed.slice(0, -1); this.print("\b \b"); } }
      else if (ch >= " ") { this.typed += ch; this.print(ch); }
    }
  }

  private run(): void {
    const command = this.typed.trim();
    this.typed = "";
    this.print(NL);
    if (this.agent) {
      if (command === "/exit" || command === "exit") { this.agent = false; return this.prompt(); }
      if (command) this.print(`${NL}${DIM}This demo session plays a script; it doesn't answer.${RESET}${NL}${NL}`);
      this.print(`${BOLD}>${RESET} `);
      return;
    }
    if (!command) return this.prompt();
    if (command === "exit") return this.kill();
    const echo = /^echo\s+'(.*)'$/.exec(command) ?? /^echo\s+(.*)$/.exec(command);
    if (echo) { this.print(echo[1] + NL); return this.prompt(); }
    const script = scriptFor(command, this.cwd);
    if (!script) { this.print(`${DIM}Commands don't run in the demo.${RESET}${NL}`); return this.prompt(); }
    this.play(script);
  }

  private play(steps: Step[]): void {
    this.playing = [...steps];
    const next = (): void => {
      const step = this.playing?.shift();
      if (!step) { this.playing = null; this.agent = true; this.print(`${BOLD}>${RESET} `); return; }
      if ("out" in step) { this.print(this.wrap(step.out)); this.timer = setTimeout(next, step.wait); return; }
      let i = 0;
      const key = (): void => {
        if (i < step.type.length) { this.print(step.type[i++]); this.timer = setTimeout(key, 45); }
        else this.timer = setTimeout(next, step.wait);
      };
      key();
    };
    next();
  }

  /** A reply's words in lines that fit the terminal. */
  private wrap(out: string): string {
    if (!out.startsWith(WRAP)) return out;
    const width = Math.max(20, this.cols - 2);
    const lines: string[] = [];
    let current = "";
    for (const word of out.slice(WRAP.length).trimEnd().split(" ")) {
      if (current && current.length + 1 + word.length > width) { lines.push(current); current = word; }
      else current = current ? `${current} ${word}` : word;
    }
    return [...lines, current].join(NL) + NL;
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.playing = null;
    this.agent = false;
    this.typed = "";
    this.print(`^C${NL}`);
    this.prompt();
  }
}
