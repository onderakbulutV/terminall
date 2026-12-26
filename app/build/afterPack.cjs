// Runs before the app is signed. The compiler leaves the paths of the folder it built node-pty in inside its files:
// they are stripped, and a build that still names the home folder anywhere is stopped.
const { execFileSync } = require("node:child_process");
const { lstatSync, readdirSync, readFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");

function* files(folder) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name), is = lstatSync(path);
    if (is.isDirectory()) yield* files(path);
    else if (is.isFile()) yield path;
  }
}

exports.default = async function afterPack({ appOutDir, packager }) {
  const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
  const pty = join(app, "Contents/Resources/app.asar.unpacked/node_modules/node-pty/build/Release");
  for (const name of ["pty.node", "spawn-helper"]) execFileSync("strip", ["-S", "-x", join(pty, name)], { stdio: "pipe" });
  const home = Buffer.from(`${homedir()}/`);
  const naming = [...files(app)].filter((path) => readFileSync(path).includes(home));
  if (naming.length) throw new Error(`These files name the home folder:\n${naming.map((path) => path.slice(app.length + 1)).join("\n")}`);
};
