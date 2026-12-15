import { chmodSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Workspace } from "@shared/workspaces";
import { realTempDir } from "../git/testRepo";
import { listFolder, readFile, resolveIn, saveFile } from "./workspaceFiles";

function setup() {
  const base = realTempDir();
  const root = join(base, "acme-api");
  const outside = join(base, "secrets");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, ".git"));
  mkdirSync(outside);
  writeFileSync(join(outside, "key.txt"), "made-up secret\n");
  writeFileSync(join(root, "src", "app.py"), "a = 1\n");
  writeFileSync(join(root, "README.md"), "# Demo\n");
  symlinkSync(outside, join(root, "out"));
  symlinkSync(join(root, "src"), join(root, "src-link"));
  const ws: Workspace[] = [{ id: "w", name: "acme-api", folders: [root] }];
  return { root, ws, ref: (path: string) => ({ workspace: "w", root, path }) };
}

describe("finding a file in a workspace", () => {
  it("refuses folders outside the workspace, absolute paths, .. and links leading out", () => {
    const { root, ws, ref } = setup();
    expect(resolveIn(ws, { workspace: "w", root: "/elsewhere", path: "" }).ok).toBe(false);
    expect(resolveIn(ws, ref("/etc/hosts")).ok).toBe(false);
    expect(resolveIn(ws, ref("src/../../secrets/key.txt")).ok).toBe(false);
    expect(resolveIn(ws, ref("out/key.txt"))).toEqual({ ok: false, error: "That path leads outside the workspace." });
    expect(resolveIn(ws, ref("src-link/app.py"))).toEqual({ ok: true, abs: join(root, "src", "app.py") });
  });

  it("lists a folder, folders first, without .git", () => {
    const { ws, ref } = setup();
    const list = listFolder(ws, ref(""));
    expect(list.ok && list.entries.map((e) => `${e.dir ? "d" : "f"}:${e.name}`)).toEqual(["d:out", "d:src", "d:src-link", "f:README.md"]);
    expect(listFolder(ws, ref("out")).ok).toBe(false);
  });
});

describe("reading a file", () => {
  it("reads text with its line endings, and shows images as data", () => {
    const { root, ws, ref } = setup();
    writeFileSync(join(root, "win.txt"), "one\r\ntwo\r\n");
    writeFileSync(join(root, "dot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(readFile(ws, ref("win.txt"))).toMatchObject({ kind: "text", text: "one\ntwo\n", eol: "\r\n" });
    expect(readFile(ws, ref("src/app.py"))).toMatchObject({ kind: "text", text: "a = 1\n", eol: "\n" });
    expect(readFile(ws, ref("dot.png"))).toMatchObject({ kind: "image", dataUrl: "data:image/png;base64,iVBORw==" });
    writeFileSync(join(root, "spec.pdf"), "%PDF-1.4\n");
    expect(readFile(ws, ref("spec.pdf"))).toEqual({ kind: "pdf", size: 9, data: Buffer.from("%PDF-1.4\n").toString("base64") });
  });

  it("doesn't open a binary file or one that isn't UTF-8 for editing", () => {
    const { root, ws, ref } = setup();
    writeFileSync(join(root, "blob.bin"), Buffer.from([1, 0, 2]));
    writeFileSync(join(root, "latin.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    expect(readFile(ws, ref("blob.bin"))).toMatchObject({ kind: "other", why: "This file isn't text." });
    expect(readFile(ws, ref("latin.txt"))).toMatchObject({ kind: "other" });
    expect(readFile(ws, ref("src"))).toEqual({ kind: "error", error: "That isn't a file." });
  });
});

describe("saving a file", () => {
  it("writes the text back with the file's own line endings and mode", () => {
    const { root, ws, ref } = setup();
    const path = join(root, "run.sh");
    writeFileSync(path, "echo a\r\n");
    chmodSync(path, 0o755);
    const read = readFile(ws, ref("run.sh"));
    if (read.kind !== "text") throw new Error("not text");
    const saved = saveFile(ws, ref("run.sh"), "echo b\n", read.eol, read.version, false);
    expect(saved.ok).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("echo b\r\n");
    expect(statSync(path).mode & 0o777).toBe(0o755);
  });

  it("refuses to overwrite a file changed on disk since it was read, unless told to", () => {
    const { root, ws, ref } = setup();
    const read = readFile(ws, ref("src/app.py"));
    if (read.kind !== "text") throw new Error("not text");
    writeFileSync(join(root, "src", "app.py"), "a = 2  # the agent's edit\n");
    expect(saveFile(ws, ref("src/app.py"), "a = 3\n", "\n", read.version, false)).toMatchObject({ ok: false, conflict: true });
    expect(readFileSync(join(root, "src", "app.py"), "utf8")).toBe("a = 2  # the agent's edit\n");
    expect(saveFile(ws, ref("src/app.py"), "a = 3\n", "\n", read.version, true).ok).toBe(true);
    expect(readFileSync(join(root, "src", "app.py"), "utf8")).toBe("a = 3\n");
  });

  it("saves through a link inside the workspace to the real file, and never outside it", () => {
    const { root, ws, ref } = setup();
    const read = readFile(ws, ref("src-link/app.py"));
    if (read.kind !== "text") throw new Error("not text");
    expect(saveFile(ws, ref("src-link/app.py"), "b = 1\n", "\n", read.version, false).ok).toBe(true);
    expect(readFileSync(join(root, "src", "app.py"), "utf8")).toBe("b = 1\n");
    expect(saveFile(ws, ref("out/key.txt"), "x", "\n", "", true).ok).toBe(false);
    expect(saveFile(ws, ref("new.txt"), "x", "\n", "", true)).toMatchObject({ ok: false, conflict: false });
  });
});
