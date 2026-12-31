// The projects' commands you allowed, kept in a file of terminALL's own: only a fingerprint of each, no path or command.
import { dirname, join } from "node:path";
import { readText, toJsonText, writeFileAtomic } from "../config/files";
import { isObject, str } from "../json";

/** Its name, in the folder of terminALL's settings. */
const TRUST_FILE = "project-commands.json";
/** One file for chats and agents, beside the agents' own ("" keeps nothing). */
export const trustPath = (inboxPath: string | null | undefined): string => (inboxPath ? join(dirname(inboxPath), TRUST_FILE) : "");
const VERSION = 1, KEPT = 500;

export interface ProjectTrust {
  has(key: string): boolean;
  add(key: string): void;
}

/** Read again each time: chats and agents' steps are started by different parts of the app. Without a file, for this run only. */
export function projectTrust(path = ""): ProjectTrust {
  let here: string[] = [];
  const kept = (): string[] => {
    const text = path ? readText(path) : null;
    if (typeof text !== "string") return here;
    try {
      const data: unknown = JSON.parse(text);
      return isObject(data) && Array.isArray(data.allowed) ? data.allowed.map(str).filter((k) => /^[0-9a-f]{64}$/.test(k)) : [];
    } catch {
      return [];
    }
  };
  return {
    has: (key) => here.includes(key) || kept().includes(key),
    add: (key) => {
      here = [...here, key];
      if (path) writeFileAtomic(path, toJsonText({ version: VERSION, allowed: [...new Set([...kept(), key])].slice(-KEPT) }));
    },
  };
}
