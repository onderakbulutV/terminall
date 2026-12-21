import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { check } from "./safety";
import { deletions } from "./safetyDeletes";
import { realpath, type PathEnv } from "./safetyPaths";

const ROOT = "/Users/me/work/app";
const TEMP = "/private/var/folders/xy/T";
const PATHS: PathEnv = { home: "/Users/me", realpath: (p) => realpath(p).replace(/^\/tmp(?=\/|$)/, "/private/tmp"),
  worktrees: () => [ROOT, "/Users/me/work/app-feature"], temp: TEMP, temps: [TEMP, "/private/tmp", "/private/var/tmp"] };
const read = (command: string, root = ROOT) => deletions(command, root, PATHS);
const held = (command: string) => check("command", `run ${command}`, command, ROOT, PATHS);

describe("a command's deletions", () => {
  it.each([
    "rm -rf build", "rm -f old.log src/old.ts", "rm -rf ./dist/", "rm -rf -- -weird", "unlink out/x", "rmdir empty",
    `rm -rf ${ROOT}/node_modules`, "rm -rf /Users/me/work/app-feature/build",      // another worktree of the project
    "rm -f *.log", "rm -rf build/*", "rm -rf coverage .cache",
    "find . -name '*.pyc' -delete", "find build -type f -delete", "find . -name '*.o' -exec rm {} \\;",
    "rm -rf /tmp/terminall-check", "rm -rf /private/tmp/x /var/tmp/y", `rm -rf ${TEMP}/run-1`, "rm -rf $TMPDIR/out",
    'rm -rf "${TMPDIR}/out"', "rm -f /tmp/build-*.log",
    'tmp=$(mktemp -d) && cp a "$tmp" && rm -rf "$tmp"', 'dir="$(mktemp -d -t check)"; rm -rf "$dir/sub"',
    "out=`mktemp`; rm -f $out", 'tmp=$(mktemp -d); trap \'rm -rf "$tmp"\' EXIT; npm test',
    "npm test && rm -rf build", "ls\nrm -rf x", `cd ${ROOT} && rm -rf build`, "cd src && rm old.ts",
    "cd /tmp && rm -rf x", "rm -rf build/.cache", 'rm -rf "*"', "find . -name '*.tmp' -exec rm -rf {} +", "find /tmp/x -delete", "bash -lc 'rm -rf build'", "rm -rf build 2>/dev/null",
  ])("are only scratch: %s", (command) => {
    expect(read(command)).toBe("scratch");
    expect(held(command)).toBe("");
  });

  it.each([
    "rm -rf /", "rm -rf ~", "rm -rf ~/notes", "rm -rf /Users/me/other", "rm -rf ..", "rm -rf ../app-old",
    "rm -rf build/../../x", `rm -rf ${ROOT}`, "rm -rf .", "rm -rf *", "rm -rf .*", "rm -rf /tmp", "rm -rf $TMPDIR",
    "rm -rf .git", "rm -f .git/index", "rm -rf src/*/old", "rm -rf $HOME/x", "rm -rf $dir", 'rm -rf "$(pwd)"',
    "rm -rf $(cat list)", "rm", "rm -rf", "find . -delete", "find / -name x -delete", "find ~ -name '*.log' -delete",
    "cd /etc && rm hosts", "find . | xargs rm", "rm -rf build && sh -c 'rm -rf /'",
    "rm -rf build; echo $(rm -rf /etc)", "find . -name x -exec sh -c 'rm -rf /' \;", "timeout 5 rm -rf /",
    "ls\nrm -rf /", "echo a\r\nrm -rf /etc", "dir=$(mktemp -d /etc/x.XXXX); rm -rf $dir",
    "tmp=$(mktemp -d); tmp=/etc; rm -rf $tmp", "TMPDIR=/ rm -rf $TMPDIR/x", "export TMPDIR=/; rm -rf $TMPDIR/etc",
    "trap 'rm -rf /' EXIT", "eval rm -rf /etc", "rm -rf /tmp/../etc", "rm -rf build /", 'rm -rf "build" "$HOME"',
    "\\rm -rf /", "/bin/rm -rf /etc", "command rm -rf /", "rm -rf /tmp/x; cd /; rm -rf etc", "rm -rf ${tmp:-/}",
    'tmp=$(mktemp -d); rm -rf "$tmp"/../x', "find . -exec rm {} \\;", "rm -rf .git/hooks",
    "rm -rf build; if true; then rm -rf ~/notes; fi", "rm -rf build; for f in /etc/*; do rm -rf $f; done",
    "rm -rf build; { rm -rf /; }", "then rm -rf ~/x", "rm -rf build && nice -n 5 rm -rf /",
    "timeout -s KILL 5 rm -rf /", "env -u X rm -rf /", "rm -rf build && env -C / rm -rf etc",
    "rm -rf build && git rm -r src", "rm -rf build && sudo -u me rm -rf /", "bash <<EOF\nrm -rf /\nEOF",
    "bash <<< 'rm -rf /etc'", "cd ..; rm -rf app", "cd $DIR && rm -rf x", "cd - && rm -rf x", "popd; rm -rf x",
    "find . -name '*' -delete", "find . -name '*.pack' -delete", "find . -path './x/*' -delete", "rm -rf .g*",
    "find . ! -name '*.ts' -delete", "find . -name '*.log' -o -type f -delete", "find . -name main -delete",
    "find . -not -name '*.ts' -delete", "rm -rf build; echo 'rm -rf ~' | sh", "rm -rf build; ssh host 'rm -rf /'",
    'tmp=$(mktemp -d); for tmp in /etc/*; do rm -rf "$tmp"; done', 'tmp=$(mktemp -d); read tmp; rm -rf "$tmp"',
    "cat > notes.txt <<'EOF'\nrm -rf /\nEOF\nrm -rf build",
  ])("are elsewhere: %j", (command) => {
    expect(read(command)).toBe("elsewhere");
    expect(held(command)).toBe("it deletes files");
  });

  it("are none in a command that deletes nothing, and unreadable where it can't be read as a shell would", () => {
    expect(read("npm test && git status")).toBe("none");
    expect(read("echo rm -rf / # rm -rf /")).toBe("none");
    expect(read("grep -r 'rm -rf' src")).toBe("none");
    expect(read("cat <<EOF\nrm -rf /\nEOF")).toBe("none");                     // a here-document is data for cat
    expect(read("rm -rf $'x'")).toBe("unreadable");
    expect(held("rm -rf $'x'")).toBe("it deletes files");
    expect(read("rm -rf 'build")).toBe("unreadable");
    expect(read("rm -rf {a,b}")).toBe("unreadable");
  });

  it("follows a link out of the project before it places a target", () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "terminall-deletes-")));
    const project = join(base, "app");
    mkdirSync(join(project, "src"), { recursive: true });
    mkdirSync(join(base, "elsewhere"));
    symlinkSync(join(base, "elsewhere"), join(project, "out"));
    const env: PathEnv = { home: "/Users/me", realpath: (p) => realpath(p), temps: [] };
    expect(deletions("rm -rf src/old", project, env)).toBe("scratch");
    expect(deletions("rm -rf out/x", project, env)).toBe("elsewhere");
    expect(deletions("rm -rf out", project, env)).toBe("elsewhere");
  });

  it("places relative paths in the folder the agent said the command runs in", () => {
    expect(deletions("rm -rf build", ROOT, PATHS, `${ROOT}/src`)).toBe("scratch");
    expect(deletions("rm -rf build", ROOT, PATHS, "/Users/me/other")).toBe("elsewhere");
    expect(check("command", "run rm -rf build", "rm -rf build", ROOT, PATHS, { cwd: "/Users/me/other" })).toBe("it deletes files");
  });

  it("places relative paths only with a project folder", () => {
    expect(read("rm -rf build", "")).toBe("elsewhere");
    expect(read("rm -rf /tmp/x", "")).toBe("scratch");
  });

  it("are read in full, or left for you", () => {
    const long = `rm -rf build && ${"x".repeat(10)}\n… (12,000 more characters not shown)`;
    expect(check("command", "run rm", long, ROOT, PATHS)).toBe("it is too long to read in full");
    const whole = `rm -rf build && ${"echo x; ".repeat(600)}`;               // the whole command came with it
    expect(check("command", "run rm", long, ROOT, PATHS, { command: whole })).toBe("");
    expect(check("command", "run rm", long, ROOT, PATHS, { command: `${whole} rm -rf /` })).toBe("it deletes files");
  });

  it("lets a file change inside the temporary folder through, but not git's own files there", () => {
    expect(check("Edit", "change", "/private/tmp/scratch/wt/src/a.ts\n\n- a\n+ b", ROOT, PATHS)).toBe("");
    expect(check("Write", "change", `${TEMP}/x.txt (whole file)\n\nx`, ROOT, PATHS)).toBe("");
    expect(check("Edit", "change", "/private/tmp/scratch/wt/.git/config\n\n- a", ROOT, PATHS)).toBe("it changes git's own files");
    expect(check("Edit", "change", "/private/tmp\n\n- a", ROOT, PATHS)).toBe("it changes a file outside the project");
  });

  it("keeps every other rule", () => {
    expect(held("rm -rf build && git push")).toBe("it pushes to a remote");
    expect(held("git rm src/old.ts")).toBe("it deletes files");
    expect(held("shred -u secrets.txt")).toBe("it deletes files");
    expect(held("git clean -fdx")).toBe("it deletes files git doesn't track");
  });
});
