// Signs terminALL with the Developer ID certificate's SHA-1 hash instead of its name. codesign doesn't find a
// certificate whose name has letters outside ASCII (such as "Ö") by that name, but always finds it by its hash.
const { signAsync } = require("@electron/osx-sign");

module.exports = async function sign(options) {
  const hash = /[0-9A-F]{40}/i.exec(options.identity ?? "")?.[0];
  if (!hash) throw new Error("No Developer ID Application certificate to sign with.");
  await signAsync({ ...options, identity: hash });
};
