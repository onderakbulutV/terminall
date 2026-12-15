import { constants, copyFileSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { lexists } from "./paths";
import { query } from "./queries";
import type { Runner } from "./run";

const ENV_NAME = /^\.env(\.[\w.-]+)?$/;

const isPlainFile = (path: string): boolean => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

// Exit 0 only when git ignores the path there; a tracked file is never reported as ignored.
const ignoredIn = async (run: Runner, checkout: string, name: string): Promise<boolean> =>
  (await query(run, checkout, "check-ignore", "--quiet", "--", name)).code === 0;

export async function envFiles(source: string, run: Runner): Promise<string[]> {
  let names: string[];
  try {
    names = readdirSync(source).filter((n) => ENV_NAME.test(n) && isPlainFile(join(source, n))).sort();
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) if (await ignoredIn(run, source, name)) out.push(name);
  return out;
}

export async function copyEnvFiles(source: string, dest: string, names: string[], run: Runner): Promise<string[]> {
  const copied: string[] = [];
  for (const name of names) {
    if (!ENV_NAME.test(name)) continue;
    const from = join(source, name);
    const to = join(dest, name);
    if (!isPlainFile(from) || lexists(to) || !(await ignoredIn(run, dest, name))) continue;
    try {
      copyFileSync(from, to, constants.COPYFILE_EXCL);
      copied.push(name);
    } catch {
      // left out: the form says which files were copied
    }
  }
  return copied;
}
