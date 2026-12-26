import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentInstall } from "@shared/agentInstalls";
import type { AgentPackage } from "../core/agent/agentPackages";
import { AgentClis } from "./agentClis";
import { downloadPackage, type Fetch } from "./agentDownload";

let dir: string, home: string, root: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-clis-"));
  home = join(dir, "home");
  root = join(dir, "clis");
  mkdirSync(home);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** An npm archive with one executable, and what terminALL knows about it. */
function pack(executable: string, text: string, version = "902.1.358"): { pkg: AgentPackage; bytes: Buffer } {
  const from = mkdtempSync(join(dir, "pack-"));
  const at = join(from, "package", executable);
  mkdirSync(join(at, ".."), { recursive: true });
  writeFileSync(at, text);
  chmodSync(at, 0o755);
  execFileSync("/usr/bin/tar", ["-czf", join(from, "p.tgz"), "-C", from, "package"]);
  const bytes = readFileSync(join(from, "p.tgz"));
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { bytes, pkg: { version, url: "https://packages.example/p.tgz", integrity, size: bytes.length, unpacked: text.length, executable } };
}
const serve = (bytes: Buffer): Fetch => async () => new Response(new Uint8Array(bytes));
/** Sends the first half, then nothing more until it is stopped. */
const stall = (bytes: Buffer): Fetch => async (_url, { signal }) => new Response(new ReadableStream({
  start(c) {
    c.enqueue(new Uint8Array(bytes.subarray(0, bytes.length >> 1)));
    signal.addEventListener("abort", () => c.error(signal.reason));
  },
}));

function clis(fetch: Fetch, claude: AgentPackage, more: { demo?: boolean } = {}) {
  const told: AgentInstall[][] = [];
  const codex = { ...claude, executable: "vendor/codex", version: "900.177.4" };
  const app = new AgentClis({ root, home, path: join(home, "bin"), fetch, packages: { claude, codex }, changed: (list) => told.push(list), ...more });
  return { app, told, claude: () => app.list()[0], states: () => told.map((list) => list[0].state) };
}
function ownClaude(version: string): string {
  const link = join(home, "bin", "claude"), real = join(home, "versions", version, "claude");
  mkdirSync(join(real, ".."), { recursive: true });
  mkdirSync(join(home, "bin"), { recursive: true });
  writeFileSync(real, Buffer.from("cffaedfe00000000", "hex"));
  chmodSync(real, 0o755);
  rmSync(link, { force: true });
  execFileSync("/bin/ln", ["-s", real, link]);
  return link;
}

describe("the agents' copies", () => {
  it("are the user's own when they are new enough, and nothing is downloaded", () => {
    const link = ownClaude("902.1.358");
    const { app, claude } = clis(async () => { throw new Error("no download expected"); }, pack("claude", "x").pkg);
    expect(app.executable("claude")).toBe(link);
    expect(claude()).toMatchObject({ state: "ready", own: true, version: "902.1.358", update: "" });
  });

  it("are downloaded to the path given from the start, so they run without a restart", async () => {
    const { pkg, bytes } = pack("claude", "#!/bin/sh\necho hello\n");
    const { app, claude, states } = clis(serve(bytes), pkg);
    const path = app.executable("claude");
    expect(claude()).toMatchObject({ state: "missing", tooOld: "", size: bytes.length });
    expect(existsSync(path)).toBe(false);
    expect(await app.install("claude")).toBe("");
    expect(app.executable("claude")).toBe(path);
    expect(execFileSync(path).toString()).toBe("hello\n");
    expect(claude()).toMatchObject({ state: "ready", own: false, version: "902.1.358", update: "" });
    expect(states()[0]).toBe("downloading");
    expect(states()).toContain("unpacking");
    expect(states().at(-1)).toBe("ready");
    expect(readdirSync(root)).toEqual(["claude"]);
  });

  it("names the user's own copy that is too old", () => {
    ownClaude("902.1.300");
    const { app, claude } = clis(serve(Buffer.alloc(0)), pack("claude", "x").pkg);
    expect(app.executable("claude")).toBe(join(root, "claude", "claude"));
    expect(claude()).toMatchObject({ state: "missing", tooOld: "902.1.300" });
  });

  it("asks for a restart when the user installs their own while the app runs", () => {
    const { app, claude } = clis(serve(Buffer.alloc(0)), pack("claude", "x").pkg);
    app.executable("claude");
    ownClaude("902.1.358");
    expect(claude()).toMatchObject({ state: "restart", own: true, version: "902.1.358" });
  });

  it("keep running after terminALL is updated, and offer the newer one", async () => {
    const first = pack("claude", "one"), second = pack("claude", "two", "902.1.400");
    await clis(serve(first.bytes), first.pkg).app.install("claude");
    const { app, claude } = clis(serve(second.bytes), second.pkg);
    expect(claude()).toMatchObject({ state: "ready", version: "902.1.358", update: "902.1.400" });
    await app.install("claude");
    expect(claude()).toMatchObject({ state: "ready", version: "902.1.400", update: "" });
    expect(readFileSync(app.executable("claude"), "utf8")).toBe("two");
    expect(readdirSync(root)).toEqual(["claude"]);
  });

  it("stop downloading when cancelled, without an error and with nothing left behind", async () => {
    const { pkg, bytes } = pack("claude", "x".repeat(5000));
    const { app, claude, told } = clis(stall(bytes), pkg);
    const installing = app.install("claude");
    expect(await app.install("claude")).toBe("");                 // one at a time
    while (!(told.at(-1)![0].progress > 0) && !(claude().progress > 0)) await new Promise((r) => setTimeout(r, 2));
    app.cancel("claude");
    expect(await installing).toBe("");
    expect(claude().state).toBe("missing");
    expect(readdirSync(root)).toEqual([]);
  });

  it("are all there in the demo, which downloads nothing", async () => {
    const { app } = clis(async () => { throw new Error("no download expected"); }, pack("claude", "x").pkg, { demo: true });
    expect(app.list().map((a) => a.state)).toEqual(["ready", "ready"]);
    expect(await app.install("claude")).toBe("");
  });
});

describe("a download that goes wrong", () => {
  it("never takes the place of the copy that works", async () => {
    const good = pack("claude", "good");
    await clis(serve(good.bytes), good.pkg).app.install("claude");
    const next = pack("claude", "next", "902.1.400");
    const tampered = Buffer.from(next.bytes);
    tampered[tampered.length - 1] ^= 1;
    const { app, claude } = clis(serve(tampered), next.pkg);
    expect(String(await app.install("claude"))).toContain("arrived damaged");
    expect(claude()).toMatchObject({ state: "ready", version: "902.1.358" });
    expect(readFileSync(app.executable("claude"), "utf8")).toBe("good");
    expect(readdirSync(root)).toEqual(["claude"]);
  });

  it("says why: the server, a full disk, a connection that stops, a package without the executable", async () => {
    const { pkg, bytes } = pack("claude", "x".repeat(5000));
    const run = (fetch: Fetch, more = {}, p = pkg) => downloadPackage(p, join(root, "claude"),
      { fetch, signal: new AbortController().signal, progress: () => {}, unpacking: () => {}, ...more });
    await expect(run(async () => new Response("", { status: 503 }))).rejects.toThrow("(503)");
    await expect(run(serve(bytes), { free: async () => 1000 })).rejects.toThrow("free disk space");
    await expect(run(stall(bytes), { idle: 30 })).rejects.toThrow("The download stopped");
    await expect(run(async () => { throw new Error("net::ERR_INTERNET_DISCONNECTED"); })).rejects.toThrow("The download stopped");
    await expect(run(serve(bytes), {}, { ...pkg, executable: "other" })).rejects.toThrow("isn't what terminALL expected");
    expect(readdirSync(root)).toEqual([]);
  });

  it("is cleared away at the next start once it is old", () => {
    const { pkg } = pack("claude", "x");
    for (const name of [".part-old", ".part-new"]) mkdirSync(join(root, name), { recursive: true });
    utimesSync(join(root, ".part-old"), 1, 1);
    clis(serve(Buffer.alloc(0)), pkg);
    expect(readdirSync(root)).toEqual([".part-new"]);
  });
});
