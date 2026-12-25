import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newerCli, pathVersion } from "./newerCli";

const NATIVE = Buffer.from("cffaedfe00000000", "hex");
let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "newer-cli-")); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** Installs the user's own CLI at `real` (under the home folder), linked from its bin folder. */
function install(real: string, content: Buffer | string = NATIVE): string {
  const file = join(home, real), link = join(home, "bin", "claude");
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(dirname(link), { recursive: true });
  writeFileSync(file, content);
  chmodSync(file, 0o755);
  rmSync(link, { force: true });
  symlinkSync(file, link);
  return link;
}
const pick = (version = "2.1.346") => newerCli("claude", { path: "/app/claude", version }, join(home, "bin"), home);

describe("which copy of a CLI runs", () => {
  it("reads the version a real path names", () => {
    expect(pathVersion("/h/share/claude/versions/2.1.358")).toBe("2.1.358");
    expect(pathVersion("/h/versions/bundles/2.1.358@2e91.35ab/claude.app/Contents/MacOS/claude")).toBe("2.1.358");
    expect(pathVersion("/h/releases/0.179.0-aarch64-apple-darwin/bin/codex")).toBe("0.179.0");
    expect(pathVersion("/opt/homebrew/bin/claude")).toBe("");
  });

  it("is the user's own while it is newer, by its link, so it outlives an update", () => {
    const link = install("versions/2.1.358/claude");
    expect(pick()).toBe(link);
    expect(pick("2.1.358")).toBe("/app/claude");
    expect(pick("2.1.400")).toBe("/app/claude");
  });

  it("looks past a script that comes first on the PATH", () => {
    const link = install("versions/2.1.358/claude");
    mkdirSync(join(home, "first"));
    writeFileSync(join(home, "first", "claude"), "#!/bin/sh\n", { mode: 0o755 });
    expect(newerCli("claude", { path: "/app/claude", version: "2.1.346" }, `${join(home, "first")}:${join(home, "bin")}`, home)).toBe(link);
  });

  it("is the shipped one when the user's own can't be judged or isn't the same major version", () => {
    install("versions/3.0.0/claude");
    expect(pick()).toBe("/app/claude");
    install("tools/claude");
    expect(pick()).toBe("/app/claude");
    install("versions/2.1.358/claude", "#!/bin/sh\n");
    expect(pick()).toBe("/app/claude");
    install("versions/2.1.358/claude");
    expect(pick("")).toBe("/app/claude");
  });
});
