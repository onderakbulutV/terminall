import { homedir, userInfo } from "node:os";

/** How a terminal's shell starts: the user's own login shell, in their home folder. */
export interface ShellLaunch {
  file: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

/**
 * The user's login shell. Started as a login shell, it reads the user's profile, so commands such as
 * `claude` and `codex` are found even when the app was opened from Finder, which gives it a bare PATH.
 */
export function loginShell(baseEnv: NodeJS.ProcessEnv = process.env): ShellLaunch {
  const file = userInfo().shell || baseEnv.SHELL || "/bin/zsh";
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv)) if (value !== undefined) env[key] = value;
  return {
    file,
    args: ["-l"],
    cwd: homedir(),
    env: {
      ...env,
      SHELL: file,
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      TERM_PROGRAM: "terminALL",
      LANG: env.LANG || "en_US.UTF-8",
    },
  };
}
