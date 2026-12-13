// The command line's one-off jobs (the Python cli.py's --report, --project, --json and --all): when one is asked
// for, terminALL prints it and quits without opening a window. The rest of the command line (--demo, Chromium's own
// switches) is left alone, so this scans for its flags rather than parsing every argument.

export type OneOff =
  /** A Markdown report of a day's work ("today" or YYYY-MM-DD), or of one project's with `project`. */
  | { kind: "report"; day: string; project: string | null }
  /** The sessions as JSON; `all`: closed ones too. */
  | { kind: "json"; all: boolean }
  /** The command line asks for something that can't be done, and why. */
  | { kind: "error"; message: string };

/** The value of `--name value` or `--name=value` at `i` (value: undefined when the flag has none). */
function flag(argv: readonly string[], i: number, name: string): { found: boolean; value?: string; used: number } {
  const arg = argv[i];
  if (arg.startsWith(`${name}=`)) return { found: true, value: arg.slice(name.length + 1), used: 1 };
  if (arg !== name) return { found: false, used: 0 };
  const next = argv[i + 1];
  return next !== undefined && !next.startsWith("-") ? { found: true, value: next, used: 2 } : { found: true, used: 1 };
}

/** The one-off job the command line asks for; null opens the window as usual. */
export function oneOffFrom(argv: readonly string[]): OneOff | null {
  let report: string | null = null;
  let project: string | null = null;
  let json = false;
  let all = false;
  for (let i = 0; i < argv.length;) {
    const r = flag(argv, i, "--report");
    const p = r.found ? r : flag(argv, i, "--project");
    if (r.found) report = r.value || "today";
    else if (p.found) {
      if (!p.value) return { kind: "error", message: "--project needs a project's name or folder" };
      project = p.value;
    } else if (argv[i] === "--json") json = true;
    else if (argv[i] === "--all") all = true;
    i += Math.max(1, p.used);
  }
  if (project !== null && report === null) {
    return { kind: "error", message: "--project goes with --report, e.g. --report today --project acme-api" };
  }
  if (report !== null) return { kind: "report", day: report, project };
  return json ? { kind: "json", all } : null;
}
