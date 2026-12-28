// Compresses the disk image with LZMA, which electron-builder doesn't offer (macOS reads it since 10.15), and writes
// update.json: the release an installed terminALL updates itself to, with its download's size and checksum.
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync, renameSync, rmSync, writeFileSync } = require("node:fs");
const { basename, dirname, join } = require("node:path");
const { version } = require("../package.json");

const RELEASES = "https://github.com/onderakbulutV/terminall/releases/download";

exports.default = async function afterDmg({ artifactPaths }) {
  for (const image of artifactPaths.filter((path) => path.endsWith(".dmg"))) {
    const smaller = image.replace(/\.dmg$/, ".lzma.dmg");
    rmSync(smaller, { force: true });
    execFileSync("hdiutil", ["convert", image, "-format", "ULMO", "-o", smaller], { stdio: "pipe" });
    renameSync(smaller, image);
  }
  for (const zip of artifactPaths.filter((path) => path.endsWith(".zip"))) {
    const data = readFileSync(zip);
    const updateTo = { version, name: `terminALL ${version}`, pub_date: new Date().toISOString(), url: `${RELEASES}/v${version}/${basename(zip)}`,
      sha256: createHash("sha256").update(data).digest("hex"), size: data.length };
    writeFileSync(join(dirname(zip), "update.json"), `${JSON.stringify({ currentRelease: version, releases: [{ version, updateTo }] }, null, 2)}\n`);
  }
  return [];
};
