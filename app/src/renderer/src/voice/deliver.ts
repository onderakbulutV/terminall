// The finished words: into the field they were dictated for, or kept and offered back. Never sent.
import { useComposer } from "../store/composer";
import { useDashboard } from "../store/dashboard";
import { useSheet } from "../store/sheet";
import { useTabs } from "../store/tabs";
import { notify } from "../store/toasts";
import { inSight } from "./inSight";
import { announce, useVoice, type Target } from "./store";
import { placement } from "./target";
import { insertedAnnouncement, insertedNotice, stillListed } from "./wording";

/** The row the message field writes to now. */
export function selectedRow(): { sid: string; name: string } | null {
  const { state, options } = useDashboard.getState();
  return state?.sessions.find((s) => s.sid === options.feedFor) ?? null;
}

export function deliver(text: string, target: Target): void {
  if (placement(target, { selected: selectedRow()?.sid ?? null }) === "offer") {
    useVoice.setState({ offer: { text, target } });
    announce("Dictated text kept: its field is gone");
    return;
  }
  target.node.insert(text);
  const note = insertedNotice(target, inSight(target.node.element()));
  if (note) notify(note, "information", 5);
  announce(insertedAnnouncement(target));
}

/** The offer's Insert: the dashboard shows the row the words were dictated for, then its message field takes them. */
export function insertOffered(text: string, target: Target): void {
  useVoice.setState({ offer: null });
  if (!stillListed(target, useDashboard.getState().state?.sessions ?? [])) {
    notify(`${target.name} isn't listed any more, so the words weren't put anywhere.`, "warning", 6);
    return;
  }
  useSheet.getState().close();
  useTabs.getState().showDashboard();
  const dashboard = useDashboard.getState();
  if (dashboard.options.feedFor !== target.key) dashboard.focus(target.key);   // focus() on the selected row would clear it
  useComposer.getState().setMode("session");
  target.node.insert(text);
}
