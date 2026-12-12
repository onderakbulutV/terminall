import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { priceFor, PRICES } from "../claude/pricing";
import { Session } from "../claude/session";
import { DEFAULT_SETTINGS, type CoreSettings } from "../settings";
import { tempDir } from "../testing/fixtures";
import { defaultConfigPath, loadConfig } from "./configFile";
import { parseToml } from "./toml";

let dir: string;

function write(text: string): string {
  const path = join(dir, "config.toml");
  writeFileSync(path, text);
  return path;
}

const session = (settings: CoreSettings) => new Session({ sid: "x", name: "x", cwd: "", live: false, status: "", pid: null,
  tty: "-", started: 0, statusSince: 0, main: null, agents: [] }, settings);

beforeEach(() => {
  dir = tempDir();
});

describe("loadConfig", () => {
  it("is silent about a missing default file but reports a missing explicit one", () => {
    expect(loadConfig(join(dir, "nope.toml"), false).warnings).toEqual([]);
    expect(loadConfig(join(dir, "missing.toml"), true).warnings[0]).toContain("not found");
  });

  it("applies settings, colours and prices", () => {
    const path = write(`
[dashboard]
interval = 2
[notifications]
finished = false
sound = ""
[alerts]
stuck_minutes = 5
[colors]
terminal = "#112233"
sessions = ["#aabbcc"]
[prices]
"claude-test-1" = [1, 2, 0.5]
`);
    const { settings, prices, warnings } = loadConfig(path, true);
    expect(warnings).toEqual([]);
    expect([settings.refreshInterval, settings.notifyFinished, settings.notifySound, settings.stuckMinutes]).toEqual([2, false, "", 5]);
    expect(settings.terminalColor).toBe("#112233");
    expect(session(settings).color).toBe("#aabbcc");
    expect(priceFor("claude-test-1-20260101", { ...PRICES, ...prices })).toEqual([1, 2, 0.5]);
    expect(DEFAULT_SETTINGS.stuckMinutes).toBe(10);                          // the defaults themselves never change
  });

  it("keeps the defaults for bad values and unknown keys", () => {
    const path = write(`
[dashboard]
interval = "fast"
colour = 1
[colors]
terminal = "cyan"
[nonsense]
x = 1
[prices]
"claude-x" = [1, 2]
`);
    const { settings, prices, warnings } = loadConfig(path, true);
    expect(warnings).toHaveLength(5);
    expect(settings.refreshInterval).toBe(1.0);
    expect(settings.terminalColor).toBe("#56d4dd");
    expect(priceFor("claude-x", { ...PRICES, ...prices })).toBeNull();
  });

  it("reports broken TOML instead of throwing", () => {
    expect(loadConfig(write("[dashboard\n"), true).warnings[0]).toContain("Ignoring");
  });

  it("reads the README's example file", () => {
    const path = write(`
[dashboard]
interval = 1.0             # refresh interval, seconds
history_hours = 24

[notifications]
enabled = true
min_working_seconds = 20   # …after working at least this long
sound = "Glass"

[alerts]
context_window = 0         # tokens

[codex]
enabled = true

[shell_history]
enabled = false

[colors]
terminal = "#56d4dd"
sessions = ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"]

[prices]                   # $ per million tokens: [input, output, cache read]
"claude-opus-5-5" = [4, 20, 0.20]
`);
    const { settings, prices, warnings } = loadConfig(path, true);
    expect(warnings).toEqual([]);
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(prices).toEqual({ "claude-opus-5-5": [4, 20, 0.2] });
  });

  it("puts the default file under the XDG folder when there is one", () => {
    expect(defaultConfigPath("/Users/test")).toBe("/Users/test/.config/terminall/config.toml");
    expect(defaultConfigPath("/Users/test", "/x")).toBe("/x/terminall/config.toml");
  });
});

describe("parseToml", () => {
  it("reads the subset config.toml uses", () => {
    const data = parseToml(`top = 'lit'\n[a]\nn = -1_000\nf = 1e3\nh = 0x1f\ns = "tab\\there \\u00e9"\n`
      + `list = [\n  1, # one\n  "two",\n]\n"quoted key" = true\n`);
    expect(data).toEqual({ top: "lit", a: { n: -1000, f: 1000, h: 31, s: "tab\there é", list: [1, "two"], "quoted key": true } });
  });

  it("refuses what it doesn't understand rather than misreading it", () => {
    for (const text of ["a = 2026-01-01", "a = {x = 1}", "a.b = 1", "[a.b]", "[[a]]", 'a = """x"""', "a = 1\na = 2",
      "[a]\n[a]", 'a = "open', "a = 1 2", "a = truely"]) {
      expect(() => parseToml(text), text).toThrow(/line/);
    }
  });

  it("treats __proto__ as an ordinary key", () => {
    const data = parseToml('[prices]\n"__proto__" = [1, 2, 3]\n');
    expect(Object.keys(data.prices as object)).toEqual(["__proto__"]);
  });
});
