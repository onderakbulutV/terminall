// node-pty starts each shell through its `spawn-helper` program. Its prebuilt copy is published without the
// executable bit, and then every shell fails with "posix_spawnp failed". Runs after npm install.
const fs = require("node:fs");
const path = require("node:path");

const prebuilds = path.join(__dirname, "..", "node_modules", "node-pty", "prebuilds");

for (const platform of fs.existsSync(prebuilds) ? fs.readdirSync(prebuilds) : []) {
  const helper = path.join(prebuilds, platform, "spawn-helper");
  if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
}
