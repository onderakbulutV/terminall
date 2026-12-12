// The user's API key in the macOS Keychain (login keychain), through the `security` tool.
//
// The key goes to `security` on its standard input (its interactive mode), never on a command line, so other
// processes can't read it from the process list. It is never written to the settings file, shown back to the
// page, logged or put in a notice.
import { execFile } from "node:child_process";

export const SERVICE = "terminALL Anthropic API key";
export const ACCOUNT = "terminall";
export const KEY_RE = /^[A-Za-z0-9_-]{20,200}$/;
const NOT_A_KEY = "That doesn't look like an API key (letters, digits, - and _ only).";

/** Runs `security` with these arguments and standard input; resolves to its exit code and output. */
export type SecurityRunner = (args: string[], stdin: string | null) => Promise<{ code: number; stdout: string }>;

/** Where the key is kept: the Keychain, or memory for tests and the demo. */
export interface KeyStore {
  save(key: string): Promise<{ ok: boolean; why: string }>;
  load(): Promise<string | null>;
  hasKey(): Promise<boolean>;
  delete(): Promise<boolean>;
}

/** The real runner: /usr/bin/security, with a ten second limit. */
export const runSecurity: SecurityRunner = (args, stdin) => new Promise((resolve) => {
  const child = execFile("/usr/bin/security", args, { timeout: 10_000 }, (error, stdout) => {
    const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
    resolve({ code, stdout: String(stdout ?? "") });
  });
  child.stdin?.end(stdin ?? "");
});

export class Keychain implements KeyStore {
  constructor(
    private readonly run: SecurityRunner = runSecurity,
    readonly service = SERVICE,
    readonly account = ACCOUNT,
  ) {}

  async save(key: string): Promise<{ ok: boolean; why: string }> {
    const clean = (key || "").trim();
    if (!KEY_RE.test(clean)) return { ok: false, why: NOT_A_KEY };
    const { code } = await this.run(["-i"], `add-generic-password -U -a "${this.account}" -s "${this.service}" -w ${clean}\n`);
    return code === 0 ? { ok: true, why: "" } : { ok: false, why: "The Keychain refused to save the key." };
  }

  async load(): Promise<string | null> {
    const { code, stdout } = await this.run(["find-generic-password", "-a", this.account, "-s", this.service, "-w"], null);
    const key = stdout.trim();
    return code === 0 && KEY_RE.test(key) ? key : null;
  }

  async hasKey(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  async delete(): Promise<boolean> {
    const { code } = await this.run(["-i"], `delete-generic-password -a "${this.account}" -s "${this.service}"\n`);
    return code === 0;
  }
}

/** For tests and the demo: never touches the real Keychain. */
export class MemoryKeychain implements KeyStore {
  constructor(private key: string | null = null) {}

  async save(key: string): Promise<{ ok: boolean; why: string }> {
    const clean = (key || "").trim();
    if (!KEY_RE.test(clean)) return { ok: false, why: NOT_A_KEY };
    this.key = clean;
    return { ok: true, why: "" };
  }

  async load(): Promise<string | null> {
    return this.key;
  }

  async hasKey(): Promise<boolean> {
    return this.key !== null;
  }

  async delete(): Promise<boolean> {
    this.key = null;
    return true;
  }
}
