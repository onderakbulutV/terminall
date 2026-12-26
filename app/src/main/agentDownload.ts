// Downloads an agent's package into its folder: checked against the checksum terminALL knows before anything is
// unpacked, and moved into place only once it is whole, so a broken download never runs.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isExecutable } from "../core/agent/cli";
import type { AgentPackage } from "../core/agent/agentPackages";

export type Fetch = (url: string, options: { signal: AbortSignal }) => Promise<Pick<Response, "ok" | "status" | "body">>;

/** Names the version of the package in a folder. */
export const ABOUT = "terminall.json";
const PART = ".part-";
const STALE_MS = 60 * 60_000;
const SPARE = 200_000_000;                     // left free besides the download
const IDLE_MS = 60_000;
const LOST = "The download stopped. Check your connection and try again.";

export interface DownloadOptions {
  fetch: Fetch;
  signal: AbortSignal;
  /** Bytes received so far. */
  progress(bytes: number): void;
  unpacking(): void;
  /** Bytes free where the folder is. */
  free?: (dir: string) => Promise<number>;
  idle?: number;
}

const freeBytes = async (dir: string): Promise<number> => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

const unpack = (archive: string, into: string, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  execFile("/usr/bin/tar", ["-xzf", archive, "-C", into, "--strip-components", "1"], { signal }, (e) => (e ? reject(e) : resolve()));
});

/** Removes what an interrupted download left behind. */
export function removeLeftovers(root: string, now = Date.now()): void {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root).filter((n) => n.startsWith(PART))) {
    const path = join(root, name);
    if (now - statSync(path).mtimeMs > STALE_MS) rmSync(path, { recursive: true, force: true });
  }
}

/** Puts the package in `folder`, over the one that is there. */
export async function downloadPackage(pkg: AgentPackage, folder: string, o: DownloadOptions): Promise<void> {
  const root = dirname(folder);
  mkdirSync(root, { recursive: true });
  const needed = pkg.size + pkg.unpacked;
  if (await (o.free ?? freeBytes)(root) < needed + SPARE) {
    throw new Error(`It needs about ${Math.ceil(needed / 1e8) * 100} MB of free disk space.`);
  }
  const part = mkdtempSync(join(root, PART));
  const idle = new AbortController();
  const stop = AbortSignal.any([o.signal, idle.signal]);
  const wait = o.idle ?? IDLE_MS;
  let timer = setTimeout(() => idle.abort(), wait);
  let connected = true;
  try {
    const archive = join(part, "package.tgz"), whole = join(part, basename(folder));
    const reply = await o.fetch(pkg.url, { signal: stop }).catch((e: unknown) => { connected = false; throw e; });
    if (!reply.ok || !reply.body) throw new Error(`The download server answered with an error (${reply.status}). Try again later.`);
    const hash = createHash("sha512");
    let received = 0;
    await pipeline(reply.body as unknown as AsyncIterable<Uint8Array>, new Transform({
      transform(chunk: Buffer, _encoding, done) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), wait);
        hash.update(chunk);
        received += chunk.length;
        o.progress(received);
        done(null, chunk);
      },
    }), createWriteStream(archive), { signal: stop });
    clearTimeout(timer);
    if (`sha512-${hash.digest("base64")}` !== pkg.integrity) throw new Error("The download arrived damaged. Try again.");
    o.unpacking();
    mkdirSync(whole);
    await unpack(archive, whole, o.signal);
    if (!isExecutable(join(whole, pkg.executable))) throw new Error("The download isn't what terminALL expected. Try again.");
    writeFileSync(join(whole, ABOUT), JSON.stringify({ version: pkg.version }));
    o.signal.throwIfAborted();
    if (existsSync(folder)) renameSync(folder, join(part, "before"));
    renameSync(whole, folder);
  } catch (e) {
    if (!o.signal.aborted && (idle.signal.aborted || !connected || /net::ERR|terminated/.test(String(e)))) throw new Error(LOST, { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
    rmSync(part, { recursive: true, force: true });
  }
}
