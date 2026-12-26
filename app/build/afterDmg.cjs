// Compresses the disk image with LZMA, which electron-builder doesn't offer (macOS reads it since 10.15).
const { execFileSync } = require("node:child_process");
const { renameSync, rmSync } = require("node:fs");

exports.default = async function afterDmg({ artifactPaths }) {
  for (const image of artifactPaths.filter((path) => path.endsWith(".dmg"))) {
    const smaller = image.replace(/\.dmg$/, ".lzma.dmg");
    rmSync(smaller, { force: true });
    execFileSync("hdiutil", ["convert", image, "-format", "ULMO", "-o", smaller], { stdio: "pipe" });
    renameSync(smaller, image);
  }
  return [];
};
