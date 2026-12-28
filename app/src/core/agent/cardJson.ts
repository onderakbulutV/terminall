// A task card as JSON, in the same shape (and the same snake_case keys) as terminALL's Python app writes to
// agent-inbox.json. Reading checks every field: a field of the wrong type takes its default.
import { isSignInProvider } from "@shared/agentAccounts";
import { arr, isObject, type Json } from "../json";
import { Card, SUB_AGENTS, type LogEntry, type RunApproval, type RunLogEntry, type RunSubAgent, type Target } from "./drafts";

type Kind = "str" | "int" | "float" | "strings" | "numbers" | "dict" | "bool" | "log" | "runLog" | "approvals" | "subs";
type Field = Exclude<keyof Card, "id" | "target" | "choices" | "projects" | "targetLost" | "prompt" | "binding" | "setState">;

/** Every saved field: its key on disk and its type. choices, projects and targetLost are worked out again. */
const FIELDS: [Field, string, Kind][] = [
  ["project", "project", "str"], ["goal", "goal", "str"], ["changes", "changes", "strings"],
  ["constraints", "constraints", "strings"], ["acceptance", "acceptance", "strings"],
  ["assumptions", "assumptions", "strings"], ["source", "source", "str"], ["rules", "rules", "str"],
  ["agent", "agent", "str"], ["chain", "chain", "str"], ["step", "step", "int"], ["after", "after", "str"],
  ["chainMode", "chain_mode", "str"], ["chainRev", "chain_rev", "str"], ["input", "input", "str"],
  ["inputFrom", "input_from", "str"], ["inputCut", "input_cut", "int"], ["inputFile", "input_file", "str"], ["root", "root", "str"], ["workdir", "workdir", "str"], ["ports", "ports", "int"],
  ["state", "state", "str"], ["note", "note", "str"], ["approved", "approved", "str"],
  ["sendingText", "sending_text", "str"], ["sentText", "sent_text", "str"], ["sentAt", "sent_at", "float"],
  ["sentBefore", "sent_before", "numbers"], ["sentFloor", "sent_floor", "float"], ["log", "log", "log"],
  ["owner", "owner", "str"], ["round", "round", "int"], ["slot", "slot", "str"], ["model", "model", "str"], ["effort", "effort", "str"], ["only", "only", "strings"],
  ["avoid", "avoid", "strings"], ["finished", "finished", "float"], ["runSession", "run_session", "str"], ["runSubs", "run_subs", "subs"], ["resume", "resume", "str"],
  ["runAnswer", "run_answer", "str"], ["runLog", "run_log", "runLog"], ["runApprovals", "run_approvals", "approvals"],
  ["runStart", "run_start", "dict"], ["runChanges", "run_changes", "dict"], ["signIn", "sign_in", "str"], ["limited", "limited", "bool"],
  ["stoppedAt", "stopped_at", "float"],
];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const triple = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && isNum(v[0]) && isStr(v[1]) && isStr(v[2]);
const isApproval = (v: unknown): v is RunApproval =>
  isObject(v) && isStr(v.id) && isStr(v.kind) && isStr(v.title) && isStr(v.detail);

/** The value when it has the field's type, else undefined (the default stays). */
const isSub = (v: unknown): v is RunSubAgent => isObject(v) && isStr(v.id) && isStr(v.task) && isStr(v.model) && isStr(v.effort)
  && isStr(v.status) && Array.isArray(v.steps) && v.steps.every(isStr) && Number.isInteger(v.count);

function narrow(kind: Kind, v: unknown): unknown {
  switch (kind) {
    case "str": return isStr(v) ? v : undefined;
    case "int": return Number.isInteger(v) ? v : undefined;
    case "float": return isNum(v) ? v : undefined;
    case "strings": return Array.isArray(v) ? v.filter(isStr) : undefined;
    case "numbers": return Array.isArray(v) ? v.filter(isNum) : undefined;
    case "dict": return isObject(v) ? v : undefined;
    case "bool": return typeof v === "boolean" ? v : undefined;
    case "log": return Array.isArray(v) ? (v.filter(triple) as LogEntry[]).slice(-30) : undefined;
    case "runLog": return Array.isArray(v) ? (v.filter(triple) as RunLogEntry[]) : undefined;
    case "approvals": return Array.isArray(v) ? v.filter(isApproval) : undefined;
    case "subs": return Array.isArray(v) ? v.filter(isSub).slice(-SUB_AGENTS) : undefined;
  }
}

function targetFromJson(t: unknown): Target | null {
  if (!isObject(t)) return null;
  const { sid, name, agent, pid, tty, root, linked } = t;
  if (!isStr(sid) || !isStr(name) || !isStr(agent) || !isStr(tty) || !isStr(root)) return null;
  if (!(pid === null || Number.isInteger(pid)) || typeof linked !== "boolean") return null;
  return { sid, name, agent, pid: pid as number | null, tty, root, linked };
}

export function cardToJson(c: Card): Json {
  const d: Json = { id: c.id };
  for (const [field, key] of FIELDS) if (field !== "limited" || c.limited) d[key] = c[field];
  d.target = c.target ? { ...c.target } : null;
  return d;
}

/** A card as it was saved, or null when the record is unusable. Unknown fields are ignored. */
export function cardFromJson(d: unknown): Card | null {
  if (!isObject(d) || !isStr(d.id) || !isStr(d.goal)) return null;
  const card = new Card(d.id, "", "");
  const fields = card as unknown as Record<string, unknown>;
  for (const [field, key, kind] of FIELDS) {
    const value = narrow(kind, d[key]);
    if (value !== undefined) fields[field] = value;
  }
  card.target = targetFromJson(d.target);
  if (!isSignInProvider(card.signIn)) card.signIn = "";
  return card;
}

/** The saved requests that are objects (the newest eight). */
export const requestsFromJson = (value: unknown): Json[] => arr(value).filter(isObject).slice(-8);
