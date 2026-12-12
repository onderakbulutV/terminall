// Timeline entries from the feed: status changes, terminal activity and what terminALL sent.
import { entryId, makeEntry, type Entry, type EntryKind } from "./entry";
import type { RecordedRuns } from "./recordedRuns";
import { isTerminalKey, type FlowEvent } from "./source";

/** Feed kind -> timeline kind. */
const FLOW_KINDS: Record<string, EntryKind> = {
  start: "status", done: "status", open: "status", close: "status",
  topen: "terminal", tstart: "terminal", tdone: "terminal", tclose: "terminal",
  dash: "sent", enter: "sent", tcmd: "sent", answer: "sent", ctrlc: "sent", closewin: "sent",
};

const SENT_VERB: Record<string, string> = {
  dash: "typed", enter: "submitted", tcmd: "ran", answer: "answered", ctrlc: "sent Ctrl+C", closewin: "closed the window",
};

/** The provider and project of each row, by key. */
export type RowNames = Map<string, { provider: string; project: string }>;

function flowTitle(x: FlowEvent, kind: EntryKind): string {
  if (kind !== "sent") return x.text || x.kind;
  return `terminALL ${SENT_VERB[x.kind] ?? x.kind}` + (x.text ? `: “${x.text}”` : "");
}

/** The feed's entries of one row (`key`) or of every row (null). Polling events of a run zsh recorded
 *  are left out. */
export function flowEntries(flow: FlowEvent[], key: string | null, since: number, names: RowNames,
  recorded: RecordedRuns | null): Entry[] {
  const out: Entry[] = [];
  for (const x of flow) {
    const kind = Object.hasOwn(FLOW_KINDS, x.kind) ? FLOW_KINDS[x.kind] : undefined;
    if (!kind || x.ts < since || (key && x.sid !== key)) continue;
    if (recorded && (x.kind === "tstart" || x.kind === "tdone") && recorded.covers(x)) continue;
    const { provider, project } = names.get(x.sid) ?? { provider: isTerminalKey(x.sid) ? "Terminal" : "", project: "" };
    const title = flowTitle(x, kind);
    out.push(makeEntry({ id: entryId(x.sid, kind, x.ts, title), ts: x.ts, kind, provider, session: x.name,
      key: x.sid, project, title, detail: x.text }));
  }
  return out;
}
