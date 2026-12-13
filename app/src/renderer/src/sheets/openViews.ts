// Opening the views over the dashboard for the selected session (from the palette, the shortcuts and the panels).
import { attentionNotice } from "../dashboard/attention";
import { useDashboard } from "../store/dashboard";
import { useSheet } from "../store/sheet";
import { comparePair, NOTHING_TO_COMPARE } from "./compare/compareLogic";
import { fail, inform } from "../feedback/feedback";

/** The session selected in the dashboard (null: none). */
const selected = () => useDashboard.getState().options.feedFor;

function show(kind: string, args: Record<string, unknown>): void {
  useSheet.getState().open(kind, args);
}

/** The selected row's timeline, or every session's (`all`), searched for `query`. */
export function openTimeline(all = false, query = ""): void {
  show("timeline", { sid: selected(), all, query });
}

/** The selected row's git changes. */
export function openChanges(): void {
  show("changes", { sid: selected() });
}

/** The selected session's last messages. */
export function openReplies(): void {
  const sid = selected();
  if (sid) useSheet.getState().open("replies", { sid });
}

let asks = 0;

/** The selected session's question, when it asks one terminALL can answer; otherwise why not, in a toast. */
export async function openAnswer(): Promise<void> {
  const sid = selected() ?? "";
  const ask = ++asks;
  const before = useSheet.getState().sheet;
  const reply = await window.terminall.queries.query("question", { sid });
  if (ask !== asks || useSheet.getState().sheet !== before) return;     // asked again, or a view opened or closed meanwhile
  if (!reply.ok) fail(reply.error);
  else if (!reply.result.asking) inform(reply.result.reason);
  else show("answer", { sid });
}

/** Switches the Recently edited files panel between every session and the selected one. */
export function toggleFiles(): void {
  const all = useDashboard.getState().options.filesAll === false;
  useDashboard.getState().showAllFiles(all);
  inform("Recently edited files: " + (all ? "all" : "selected session only"));
}

/** Switches the live feed between every session and the selected one. */
export function toggleFeed(): void {
  const all = useDashboard.getState().options.feedAll === false;
  useDashboard.getState().showAllFeed(all);
  inform("Live feed: " + (all ? "all" : "selected session only"));
}

/** Shows only the rows waiting for an answer or possibly stuck, or every row again. */
export function toggleAttention(): void {
  const on = !useDashboard.getState().attention;
  useDashboard.getState().showAttention(on);
  inform(attentionNotice(on));
}

/** Two sessions side by side: the selected one and another, their replies or their git changes. */
export function openCompare(): void {
  const pair = comparePair(useDashboard.getState().state?.sessions ?? [], selected());
  if (!pair) {
    inform(NOTHING_TO_COMPARE);
    return;
  }
  show("compare", pair);
}
