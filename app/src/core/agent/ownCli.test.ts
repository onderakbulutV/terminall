import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PackagedAgent } from "@shared/agents";
import { ownCli, pathVersion } from "./ownCli";

const NATIVE = Buffer.from("cffaedfe00000000", "hex");
let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "own-cli-")); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

function file(path: string, content: Buffer | string = NATIVE): string {
  const at = join(home, path);
  mkdirSync(dirname(at), { recursive: true });
  writeFileSync(at, content);
  chmodSync(at, 0o755);
  return at;
}
/** Links the command in `bin` to the file at `real` (both under the home folder). */
function command(real: string, bin = "bin", name: PackagedAgent = "claude"): string {
  const link = join(home, bin, name);
  mkdirSync(dirname(link), { recursive: true });
  rmSync(link, { force: true });
  symlinkSync(join(home, real), link);
  return link;
}
const native = (real: string, bin = "bin") => { file(real); return command(real, bin); };
const look = (least = "2.1.346", agent: PackagedAgent = "claude") => ownCli(agent, least, join(home, "bin"), home);
// this Mac's own Homebrew folder is looked in too: only versions no real copy has are used
const none = { found: null, tooOld: "" };

describe("the user's own copy of a CLI", () => {
  it("has the version its real path names", () => {
    expect(pathVersion("/h/share/claude/versions/2.1.358")).toBe("2.1.358");
    expect(pathVersion("/h/versions/bundles/2.1.358@2e91.35ab/claude.app/Contents/MacOS/claude")).toBe("2.1.358");
    expect(pathVersion("/h/releases/0.179.0-aarch64-apple-darwin/bin/codex")).toBe("0.179.0");
    expect(pathVersion("/opt/homebrew/bin/claude")).toBe("");
  });

  it("runs from the version terminALL needs on, by its link, so it outlives an update", () => {
    const link = native("versions/902.1.358/claude");
    expect(look("902.1.346").found).toEqual({ path: link, version: "902.1.358" });
    expect(look("902.1.358").found).toEqual({ path: link, version: "902.1.358" });
  });

  it("is named, not run, when it is too old", () => {
    native("versions/902.1.358/claude");
    expect(look("902.1.400")).toEqual({ found: null, tooOld: "902.1.358" });
  });

  it("is the newest of several, past a script that comes first on the PATH", () => {
    file("first/claude", "#!/bin/sh\n");
    native("versions/902.1.358/claude");
    const newest = native("versions/902.1.360/claude", ".local/bin");
    expect(ownCli("claude", "902.1.346", `${join(home, "first")}:${join(home, "bin")}`, home).found).toEqual({ path: newest, version: "902.1.360" });
  });

  it("is left alone when it can't be judged or is of another major version", () => {
    native("versions/903.0.0/claude");
    expect(look("902.1.346")).toEqual(none);
    native("tools/claude");
    expect(look("902.1.346")).toEqual(none);
    file("versions/902.1.358/claude", "#!/bin/sh\n");
    command("versions/902.1.358/claude");
    expect(look("902.1.346")).toEqual(none);
  });

  it("is found where npm puts it, with the version its package names", () => {
    const at = ".nvm/versions/node/v26.1.0", lib = `${at}/lib/node_modules/@openai/codex`;
    file(`${lib}/bin/codex.js`, "#!/usr/bin/env node\n");
    file(`${lib}/package.json`, JSON.stringify({ name: "@openai/codex", version: "900.180.0" }));
    const executable = file(`${lib}/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex`);
    command(`${lib}/bin/codex.js`, `${at}/bin`, "codex");
    expect(look("900.177.4", "codex").found?.version).toBe("900.180.0");
    expect(look("900.177.4", "codex").found?.path.endsWith(executable.slice(home.length))).toBe(true);
  });

  it("is npm's Claude Code by its package's version, not by the version of Node in its path", () => {
    const lib = "installs/node/26.1.0/lib/node_modules/@anthropic-ai/claude-code";
    file(`${lib}/package.json`, JSON.stringify({ name: "@anthropic-ai/claude-code", version: "902.1.358" }));
    const link = native(`${lib}/bin/claude.exe`);
    expect(look("902.1.358").found).toEqual({ path: link, version: "902.1.358" });
  });
});
