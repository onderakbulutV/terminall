// Whether terminALL starts in demo mode: `--demo` on its command line, or TERMINALL_DEMO=1.

export function isDemo(argv: readonly string[], env: Record<string, string | undefined>): boolean {
  return argv.includes("--demo") || env.TERMINALL_DEMO === "1";
}
