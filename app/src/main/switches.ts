// What another program could add to terminALL's command line to steer its window or to start something as terminALL.
// The packaged app ignores it; the switches that make Electron run as plain Node are off in the build itself
// (electron-builder.yml, electronFuses).
export const REFUSED = ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-address", "remote-allow-origins",
  "renderer-cmd-prefix", "utility-cmd-prefix", "ppapi-plugin-launcher", "gpu-launcher", "browser-subprocess-path", "load-extension", "js-flags",
  "no-sandbox", "disable-web-security", "disable-site-isolation-trials", "proxy-server", "ignore-certificate-errors"] as const;

/** Takes them off before any window or helper process starts. */
export function refuseSwitches(line: { removeSwitch(name: string): void }, packaged: boolean): void {
  if (packaged) for (const name of REFUSED) line.removeSwitch(name);
}
